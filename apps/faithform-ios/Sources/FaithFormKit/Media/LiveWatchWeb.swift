import Foundation

/// The rules around the live watch page's web view, kept free of WebKit so
/// `swift test` can prove them on a plain macOS runner.
///
/// ## Why a web view at all
///
/// Live services open the web watch page (video beside Pray, Give, Schedule
/// and Notes) rather than the native player. The archive, sermons and slides
/// stay native; the native live player stays as the fallback.
///
/// ## The three rules this file owns
///
/// 1. **Where the page starts.** Signed in, a one-time address from
///    `POST /api/mobile/v1/watch/session` signs the web view in and redirects
///    to the page. Anything else — signed out, a failed call, an answer that
///    points somewhere other than this build's origin — opens the public page,
///    because watching never needs an account. The access token never appears
///    in a URL.
/// 2. **Which messages count.** Only a frame served from the API origin can
///    talk to the app, and only in the four shapes the page sends.
/// 3. **Where links go.** The page's own origin stays in the web view; every
///    other top-level destination leaves for Safari. Sub-frames (Stripe,
///    YouTube) are the page's business and are not policed.
public enum LiveWatchWeb {
    /// The `WKScriptMessageHandler` name the page posts to.
    public static let messageHandlerName = "faithformWatch"
    /// Appended to the web view's user agent so the server can tell the app.
    public static let applicationNameForUserAgent = "FaithFormApp/iOS"

    // MARK: Entry

    /// `{origin}/live/<slug>?embed=app`, or nil for a slug that is not one.
    ///
    /// The slug is checked with the server's own pattern rather than escaped,
    /// so a malformed slug can never become a different path.
    public static func publicURL(origin: URL, churchSlug: String) -> URL? {
        guard isValidSlug(churchSlug), var components = originComponents(origin) else { return nil }
        components.path = "/live/\(churchSlug)"
        components.queryItems = [URLQueryItem(name: "embed", value: "app")]
        return components.url
    }

    /// The hand-off address the server returned, if it is safe to load.
    ///
    /// Accepted only on this build's exact origin (scheme, host and port). A
    /// server-relative path is resolved against the origin. Anything else is
    /// refused, and the caller opens the public page instead.
    public static func sessionURL(_ raw: String, origin: URL) -> URL? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let resolved: URL?
        if trimmed.hasPrefix("/") && !trimmed.hasPrefix("//") {
            resolved = URL(string: trimmed, relativeTo: origin)?.absoluteURL
        } else {
            resolved = URL(string: trimmed)
        }
        guard let resolved, isSameOrigin(resolved, as: origin) else { return nil }
        return resolved
    }

    /// Where the web view should start: the signed-in hand-off when the app
    /// can get one, the public page otherwise.
    ///
    /// The hand-off is requested here, immediately before loading, every time.
    /// It is a one-time, two-minute address, so it is never cached, and it is
    /// never logged.
    public static func entryURL(api: APIClient, origin: URL, churchSlug: String) async -> URL? {
        guard let fallback = publicURL(origin: origin, churchSlug: churchSlug) else { return nil }
        do {
            let response = try await api.send(
                "api/mobile/v1/watch/session",
                method: .post,
                body: WatchSessionRequest(churchSlug: churchSlug),
                as: WatchSessionResponse.self
            )
            if let raw = response.value?.url, let url = sessionURL(raw, origin: origin) {
                return url
            }
        } catch {
            // Signed out, offline, or refused: the page still plays signed out.
        }
        return fallback
    }

    // MARK: Messages

    public enum Message: Equatable, Sendable {
        /// Open the app's own Give tab.
        case give
        /// Dismiss the web view.
        case close
        /// Open an http(s) address in Safari.
        case openExternal(URL)
        /// The page wants a signed-in member.
        case signIn
    }

    /// True when a message's frame is the API origin. `host` and `scheme` come
    /// from the frame's `WKSecurityOrigin`.
    public static func isTrustedSender(scheme: String?, host: String?, port: Int?, origin: URL) -> Bool {
        guard let host, let scheme, let expectedHost = origin.host, let expectedScheme = origin.scheme else {
            return false
        }
        guard host.lowercased() == expectedHost.lowercased(),
              scheme.lowercased() == expectedScheme.lowercased() else { return false }
        // WKSecurityOrigin reports 0 for a scheme's default port.
        let actualPort = (port == nil || port == 0) ? defaultPort(scheme) : port
        return actualPort == (origin.port ?? defaultPort(expectedScheme))
    }

    /// One of the four shapes the page sends, or nil.
    ///
    /// `body` is whatever WebKit handed over — a dictionary for a JavaScript
    /// object. Unknown types, missing fields and non-http(s) links are dropped.
    public static func parse(_ body: Any) -> Message? {
        guard let object = body as? [String: Any], let type = object["type"] as? String else { return nil }
        switch type {
        case "give": return .give
        case "close": return .close
        case "signIn": return .signIn
        case "openExternal":
            guard let raw = object["url"] as? String, let url = externalURL(raw) else { return nil }
            return .openExternal(url)
        default: return nil
        }
    }

    /// An absolute http(s) address with a host, or nil.
    public static func externalURL(_ raw: String) -> URL? {
        guard let url = URL(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = url.host, !host.isEmpty
        else { return nil }
        return url
    }

    // MARK: Navigation

    public enum NavigationDecision: Equatable, Sendable {
        /// Load it in the web view.
        case allow
        /// Cancel, and hand it to the system (Safari, Mail, Phone).
        case openExternally(URL)
        /// Cancel, and open the app's own Give tab. A FaithForm giving page
        /// never loads inside the web view: card and wallet entry happen only
        /// in the app's native giving or in the browser.
        case giveInApp
        /// Cancel, and do nothing else.
        case cancel
    }

    /// `/give`, `/give/<slug>…`, or a platform site preview's `/sites/<slug>/give…`.
    public static func isGivingPath(_ path: String) -> Bool {
        let parts = path.lowercased().split(separator: "/", omittingEmptySubsequences: true)
        if parts.first == "give" { return true }
        return parts.count >= 3 && parts[0] == "sites" && parts[2] == "give"
    }

    /// What to do with a navigation.
    ///
    /// `isMainFrame` is false for a sub-frame and nil for a request with no
    /// target frame (`target="_blank"`, `window.open`), which always leaves.
    public static func decide(url: URL?, isMainFrame: Bool?, origin: URL) -> NavigationDecision {
        guard let url else { return .cancel }
        if isMainFrame == false { return .allow }
        if isSameOrigin(url, as: origin), isGivingPath(url.path) { return .giveInApp }
        let scheme = url.scheme?.lowercased() ?? ""
        if isMainFrame == true {
            if isSameOrigin(url, as: origin) { return .allow }
            // The initial empty document, and an in-page `srcdoc`/blob.
            if scheme == "about" || scheme == "blob" { return .allow }
        }
        switch scheme {
        case "http", "https":
            return url.host?.isEmpty == false ? .openExternally(url) : .cancel
        case "mailto", "tel", "sms":
            return .openExternally(url)
        default:
            return .cancel
        }
    }

    // MARK: Helpers

    public static func isSameOrigin(_ url: URL, as origin: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased(),
              let expectedScheme = origin.scheme?.lowercased(), let expectedHost = origin.host?.lowercased()
        else { return false }
        return scheme == expectedScheme
            && host == expectedHost
            && (url.port ?? defaultPort(scheme)) == (origin.port ?? defaultPort(expectedScheme))
    }

    static func isValidSlug(_ slug: String) -> Bool {
        guard (1...100).contains(slug.count) else { return false }
        return slug.unicodeScalars.allSatisfy {
            ("a"..."z").contains($0) || ("A"..."Z").contains($0) || ("0"..."9").contains($0) || $0 == "-"
        }
    }

    private static func originComponents(_ origin: URL) -> URLComponents? {
        guard let scheme = origin.scheme, let host = origin.host else { return nil }
        var components = URLComponents()
        components.scheme = scheme
        components.host = host
        components.port = origin.port
        return components
    }

    private static func defaultPort(_ scheme: String) -> Int? {
        switch scheme.lowercased() {
        case "https": return 443
        case "http": return 80
        default: return nil
        }
    }
}

import AVFoundation
import SwiftUI
import UIKit
import WebKit
import FaithFormKit

/// "Watch live": the web watch page (video beside Pray, Give, Schedule and
/// Notes) in an in-app web view, already signed in.
///
/// Presented full screen by `RootView` in place of the native player. The
/// native `LivePlayerScreen` stays one tap away from the error state, so a
/// page that will not load never leaves someone without the service.
///
/// The rules — where the page starts, which messages count, where links go —
/// live in `LiveWatchWeb` (FaithFormKit) and are unit tested there. This file
/// is the WebKit and SwiftUI around them.
struct LiveWatchWebScreen: View {
    @Environment(\.faithformTheme) private var theme
    @Environment(\.openURL) private var openURL
    let features: ChurchFeatures
    let live: LiveMedia
    let onClose: @MainActor () -> Void
    /// Dismiss and switch to the app's own Give tab.
    let onGive: @MainActor () -> Void

    @State private var model: LiveWatchWebModel
    @State private var usesNativePlayer = false

    init(
        dependencies: AppDependencies,
        features: ChurchFeatures,
        live: LiveMedia,
        onClose: @escaping @MainActor () -> Void,
        onGive: @escaping @MainActor () -> Void
    ) {
        self.features = features
        self.live = live
        self.onClose = onClose
        self.onGive = onGive
        _model = State(
            initialValue: LiveWatchWebModel(
                api: dependencies.api,
                origin: dependencies.environment.baseURL,
                churchSlug: live.churchSlug
            )
        )
    }

    var body: some View {
        if usesNativePlayer {
            LivePlayerScreen(features: features, live: live, onClose: onClose)
        } else {
            web
        }
    }

    private var web: some View {
        VStack(spacing: 0) {
            topBar
            ZStack {
                theme.palette.background
                if let request = model.request {
                    LiveWatchWebView(
                        request: request,
                        origin: model.origin,
                        events: LiveWatchWebView.Events(
                            didFinish: { model.didFinishLoading() },
                            didFail: { model.didFailLoading() },
                            message: handle,
                            openExternally: { openURL($0) }
                        )
                    )
                    // The page lays itself out around the home indicator and
                    // the keyboard, as it does in Safari. Letting SwiftUI inset
                    // it as well would move it twice.
                    .ignoresSafeArea(.all, edges: .bottom)
                    .ignoresSafeArea(.container, edges: .horizontal)
                    .opacity(model.phase == .ready ? 1 : 0)
                }
                overlay
            }
        }
        .background(theme.palette.background.ignoresSafeArea())
        .task {
            // Silent mode must not mute a service someone chose to hear; the
            // native player sets the same category before it plays.
            try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
            // Video can go full screen and turn sideways. Not forced: the page
            // is upright until the person turns the phone.
            ScreenOrientation.permitLandscape()
            await model.start()
        }
        .onDisappear {
            // Not when handing over to the native player: it manages its own.
            if !usesNativePlayer { ScreenOrientation.enterPortrait() }
        }
    }

    // MARK: Chrome

    private var topBar: some View {
        HStack(spacing: FaithFormTokens.Spacing.md) {
            Button(action: close) {
                Image(systemName: "xmark")
                    .font(.system(size: 16, weight: .semibold))
                    .frame(
                        width: FaithFormTokens.TouchTarget.recommended,
                        height: FaithFormTokens.TouchTarget.recommended
                    )
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(theme.palette.contentPrimary)
            .accessibilityLabel(L.mediaClosePlayer)

            LiveBadge(compact: true)
            Text(live.title)
                .font(theme.font(FaithFormTokens.Text.titleMedium))
                .foregroundStyle(theme.palette.contentPrimary)
                .lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, FaithFormTokens.Spacing.sm)
        .frame(minHeight: FaithFormTokens.TouchTarget.recommended)
        .background(theme.palette.surface.ignoresSafeArea(edges: .top))
        .overlay(alignment: .bottom) {
            Rectangle().fill(theme.palette.divider).frame(height: 1)
        }
    }

    @ViewBuilder
    private var overlay: some View {
        switch model.phase {
        case .preparing, .loading:
            VStack(spacing: FaithFormTokens.Spacing.md) {
                ProgressView()
                    .progressViewStyle(.circular)
                    .controlSize(.large)
                    .tint(theme.palette.brandAccent)
                Text(L.mediaLiveConnecting)
                    .font(theme.font(FaithFormTokens.Text.bodySmall))
                    .foregroundStyle(theme.palette.contentSecondary)
                    .multilineTextAlignment(.center)
            }
            .padding(FaithFormTokens.Spacing.xl)
            .accessibilityElement(children: .combine)
        case .failed:
            VStack(spacing: FaithFormTokens.Spacing.lg) {
                EmptyStateView(
                    title: L.liveWatchFailedTitle,
                    explanation: L.liveWatchFailedBody,
                    symbol: "wifi.exclamationmark"
                )
                VStack(spacing: FaithFormTokens.Spacing.md) {
                    Button {
                        Task { await model.start() }
                    } label: {
                        Label(L.mediaRetry, systemImage: "arrow.clockwise")
                    }
                    .buttonStyle(FaithFormButtonStyle(kind: .primary, theme: theme))

                    Button {
                        // The native player keeps its own orientation rule:
                        // upright until its full-screen button is pressed.
                        ScreenOrientation.enterPortrait()
                        usesNativePlayer = true
                    } label: {
                        Label(L.liveWatchUseAppPlayer, systemImage: "play.rectangle")
                    }
                    .buttonStyle(FaithFormButtonStyle(kind: .secondary, theme: theme))
                }
                .padding(.horizontal, FaithFormTokens.Spacing.lg)
            }
            .frame(maxWidth: 420)
        case .ready:
            EmptyView()
        }
    }

    // MARK: Messages

    private func handle(_ message: LiveWatchWeb.Message) {
        switch message {
        case .close:
            close()
        case .give:
            ScreenOrientation.enterPortrait()
            onGive()
        case let .openExternal(url):
            openURL(url)
        case .signIn:
            // The app is signed in whenever this screen exists (a live service
            // is only reachable from a church's tabs). The page asking means
            // its cookie is missing, so hand the app's session over again.
            Task { await model.handOffAgain() }
        }
    }

    private func close() {
        ScreenOrientation.enterPortrait()
        onClose()
    }
}

// MARK: - Model

/// Where the web view is, and what it should load.
@MainActor
@Observable
final class LiveWatchWebModel {
    enum Phase: Equatable { case preparing, loading, ready, failed }

    /// One load. A new `id` makes the web view load again even when the
    /// address is the same (the public page after a retry).
    struct LoadRequest: Equatable {
        let id: Int
        let url: URL
    }

    private(set) var phase: Phase = .preparing
    /// Held only in memory for the one load it is for: the hand-off address is
    /// single-use and must never be cached or logged.
    private(set) var request: LoadRequest?
    let origin: URL

    @ObservationIgnored private let api: APIClient
    @ObservationIgnored private let churchSlug: String
    @ObservationIgnored private var nextId = 0
    @ObservationIgnored private var lastHandOff: Date?
    @ObservationIgnored private var starting = false

    init(api: APIClient, origin: URL, churchSlug: String) {
        self.api = api
        self.origin = origin
        self.churchSlug = churchSlug
    }

    /// Requests a fresh hand-off (or falls back to the public page) and loads.
    func start() async {
        guard !starting else { return }
        starting = true
        defer { starting = false }
        phase = .preparing
        lastHandOff = Date()
        let url = await LiveWatchWeb.entryURL(api: api, origin: origin, churchSlug: churchSlug)
        guard !Task.isCancelled else { return }
        guard let url else {
            phase = .failed
            return
        }
        nextId += 1
        request = LoadRequest(id: nextId, url: url)
        phase = .loading
    }

    /// The page asked for a signed-in member. At most once every ten seconds,
    /// so a page that keeps asking cannot spin the server.
    func handOffAgain() async {
        if let lastHandOff, Date().timeIntervalSince(lastHandOff) < 10 { return }
        await start()
    }

    func didFinishLoading() {
        if phase == .loading { phase = .ready }
    }

    func didFailLoading() {
        phase = .failed
    }
}

// MARK: - Web view

/// The `WKWebView`. Configured for live video, with one script message
/// handler and no injected script.
///
/// No `WKUserScript` and no `evaluateJavaScript`: either one turns Apple Pay
/// off for the page, and Give lives inside it.
struct LiveWatchWebView: UIViewRepresentable {
    struct Events {
        let didFinish: @MainActor () -> Void
        let didFail: @MainActor () -> Void
        let message: @MainActor (LiveWatchWeb.Message) -> Void
        let openExternally: @MainActor (URL) -> Void
    }

    let request: LiveWatchWebModel.LoadRequest
    let origin: URL
    let events: Events

    func makeCoordinator() -> Coordinator {
        Coordinator(origin: origin, events: events)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        // Persistent, so the session cookie the hand-off set keeps the member
        // signed in next time.
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.allowsPictureInPictureMediaPlayback = true
        configuration.allowsAirPlayForMediaPlayback = true
        configuration.applicationNameForUserAgent = LiveWatchWeb.applicationNameForUserAgent
        configuration.preferences.isElementFullscreenEnabled = true
        configuration.userContentController.add(
            WeakScriptMessageHandler(context.coordinator),
            name: LiveWatchWeb.messageHandlerName
        )

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        context.coordinator.load(request, in: webView)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.events = events
        context.coordinator.load(request, in: webView)
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.stopLoading()
        webView.configuration.userContentController.removeScriptMessageHandler(
            forName: LiveWatchWeb.messageHandlerName
        )
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        // Stops any audio still playing: a service heard after its screen
        // closed is sound nobody can find the source of.
        webView.pauseAllMediaPlayback(completionHandler: nil)
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let origin: URL
        var events: Events
        private var loadedId: Int?

        init(origin: URL, events: Events) {
            self.origin = origin
            self.events = events
        }

        func load(_ request: LiveWatchWebModel.LoadRequest, in webView: WKWebView) {
            guard loadedId != request.id else { return }
            loadedId = request.id
            webView.load(URLRequest(url: request.url))
        }

        // MARK: Messages

        func receive(_ message: WKScriptMessage) {
            let origin = message.frameInfo.securityOrigin
            guard LiveWatchWeb.isTrustedSender(
                scheme: origin.protocol,
                host: origin.host,
                port: origin.port,
                origin: self.origin
            ), let parsed = LiveWatchWeb.parse(message.body) else { return }
            events.message(parsed)
        }

        // MARK: Navigation

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            let decision = LiveWatchWeb.decide(
                url: navigationAction.request.url,
                isMainFrame: navigationAction.targetFrame?.isMainFrame,
                origin: origin
            )
            switch decision {
            case .allow:
                decisionHandler(.allow)
            case let .openExternally(url):
                decisionHandler(.cancel)
                events.openExternally(url)
            case .giveInApp:
                decisionHandler(.cancel)
                events.message(.give)
            case .cancel:
                decisionHandler(.cancel)
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void
        ) {
            // A server failure on the page itself is the error state, not a
            // white page. The page's own 404 ("not streaming here") renders.
            if navigationResponse.isForMainFrame,
               let http = navigationResponse.response as? HTTPURLResponse,
               http.statusCode >= 500 {
                decisionHandler(.cancel)
                events.didFail()
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            events.didFinish()
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
            if Self.isFailure(error) { events.didFail() }
        }

        func webView(
            _ webView: WKWebView,
            didFailProvisionalNavigation navigation: WKNavigation!,
            withError error: any Error
        ) {
            if Self.isFailure(error) { events.didFail() }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            // The page's own address now carries the session cookie, so a
            // reload is enough; the one-time hand-off is never replayed.
            if let url = webView.url, LiveWatchWeb.isSameOrigin(url, as: origin) {
                webView.reload()
            } else {
                events.didFail()
            }
        }

        // MARK: Windows

        /// `target="_blank"` and `window.open` leave for Safari.
        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            switch LiveWatchWeb.decide(
                url: navigationAction.request.url,
                isMainFrame: nil,
                origin: origin
            ) {
            case let .openExternally(url):
                events.openExternally(url)
            case .giveInApp:
                events.message(.give)
            case .allow, .cancel:
                break
            }
            return nil
        }

        /// A cancelled load, and the one cancelled to open a link in Safari,
        /// are not failures.
        private static func isFailure(_ error: any Error) -> Bool {
            let error = error as NSError
            if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return false }
            // WebKitErrorFrameLoadInterruptedByPolicyChange
            if error.domain == "WebKitErrorDomain" && error.code == 102 { return false }
            return true
        }
    }
}

/// Holds the coordinator weakly. `WKUserContentController` retains its
/// handlers, and the web view retains the controller, so a strong handler
/// would keep the coordinator — and through it the screen — alive forever.
@MainActor
private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var target: LiveWatchWebView.Coordinator?

    init(_ target: LiveWatchWebView.Coordinator) {
        self.target = target
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        target?.receive(message)
    }
}

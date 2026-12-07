import Foundation
import Testing
@testable import FaithFormKit

private let origin = URL(string: "https://faithform.io")!

private actor WatchTokens: TokenProviding {
    func validAccessToken() async throws -> String { "test-token" }
    func invalidate() async {}
}

private actor SignedOutTokens: TokenProviding {
    func validAccessToken() async throws -> String {
        throw APIError(code: .unauthenticated, message: "Sign in to continue.")
    }
    func invalidate() async {}
}

private func api(_ transport: StubTransport, tokens: any TokenProviding = WatchTokens()) -> APIClient {
    APIClient(
        configuration: .init(environment: APIEnvironment(key: "test", baseURL: origin), clientBuild: 7),
        transport: transport,
        tokens: tokens
    )
}

private func sessionBody(_ url: String) -> Data {
    Data(#"{"ok":true,"data":{"url":"\#(url)","expiresAt":"2026-12-06T12:02:00Z"},"meta":{"apiVersion":"2026-08-24","apiMajor":1,"requestId":"r-1","minimumSupportedClientBuild":1}}"#.utf8)
}

@Suite("Live watch web view")
struct LiveWatchWebTests {
    // MARK: Entry

    @Test func publicURLIsTheEmbeddedLivePage() {
        #expect(LiveWatchWeb.publicURL(origin: origin, churchSlug: "grace-church")?.absoluteString
            == "https://faithform.io/live/grace-church?embed=app")
        let local = URL(string: "http://localhost:3000")!
        #expect(LiveWatchWeb.publicURL(origin: local, churchSlug: "grace")?.absoluteString
            == "http://localhost:3000/live/grace?embed=app")
    }

    @Test func publicURLRefusesASlugThatIsNotOne() {
        #expect(LiveWatchWeb.publicURL(origin: origin, churchSlug: "") == nil)
        #expect(LiveWatchWeb.publicURL(origin: origin, churchSlug: "../admin") == nil)
        #expect(LiveWatchWeb.publicURL(origin: origin, churchSlug: "a/b") == nil)
        #expect(LiveWatchWeb.publicURL(origin: origin, churchSlug: "a?b=1") == nil)
        #expect(LiveWatchWeb.publicURL(origin: origin, churchSlug: String(repeating: "a", count: 101)) == nil)
    }

    @Test func sessionURLMustBeThisOrigin() {
        let good = "https://faithform.io/api/watch/app-session?slug=grace&code=abc"
        #expect(LiveWatchWeb.sessionURL(good, origin: origin)?.absoluteString == good)
        #expect(LiveWatchWeb.sessionURL("/api/watch/app-session?slug=grace&code=abc", origin: origin)?.absoluteString
            == good)
        #expect(LiveWatchWeb.sessionURL("https://evil.example/api/watch/app-session?code=abc", origin: origin) == nil)
        #expect(LiveWatchWeb.sessionURL("http://faithform.io/api/watch/app-session", origin: origin) == nil)
        #expect(LiveWatchWeb.sessionURL("https://faithform.io:8443/x", origin: origin) == nil)
        #expect(LiveWatchWeb.sessionURL("//evil.example/x", origin: origin) == nil)
        #expect(LiveWatchWeb.sessionURL("javascript:alert(1)", origin: origin) == nil)
        #expect(LiveWatchWeb.sessionURL("", origin: origin) == nil)
    }

    @Test func entryUsesTheHandOffWithoutPuttingTheTokenInAURL() async throws {
        let handOff = "https://faithform.io/api/watch/app-session?slug=grace&code=one-time"
        let transport = StubTransport([.init(status: 200, body: sessionBody(handOff))])
        let url = await LiveWatchWeb.entryURL(api: api(transport), origin: origin, churchSlug: "grace")
        #expect(url?.absoluteString == handOff)

        let request = try #require(await transport.received.first)
        #expect(request.httpMethod == "POST")
        #expect(request.url?.absoluteString == "https://faithform.io/api/mobile/v1/watch/session")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer test-token")
        #expect(request.value(forHTTPHeaderField: "X-FaithForm-Client-Build") == "7")
        let body = try JSONSerialization.jsonObject(with: try #require(request.httpBody)) as? [String: Any]
        #expect(body?["churchSlug"] as? String == "grace")
        #expect(url?.absoluteString.contains("test-token") == false)
    }

    @Test func entryFallsBackToThePublicPage() async {
        let publicPage = "https://faithform.io/live/grace?embed=app"

        // Signed out: no request is even made with a credential.
        let signedOut = StubTransport([])
        #expect(await LiveWatchWeb.entryURL(
            api: api(signedOut, tokens: SignedOutTokens()), origin: origin, churchSlug: "grace"
        )?.absoluteString == publicPage)
        #expect(await signedOut.received.isEmpty)

        // The call fails.
        let failing = StubTransport([.init(
            status: 404,
            body: Data(#"{"ok":false,"error":{"code":"not_found","message":"Nope","retryable":false},"meta":{"apiVersion":"2026-08-24","apiMajor":1,"requestId":"r-1","minimumSupportedClientBuild":1}}"#.utf8)
        )])
        #expect(await LiveWatchWeb.entryURL(api: api(failing), origin: origin, churchSlug: "grace")?.absoluteString
            == publicPage)

        // Offline.
        #expect(await LiveWatchWeb.entryURL(api: api(StubTransport([])), origin: origin, churchSlug: "grace")?
            .absoluteString == publicPage)

        // The answer points somewhere else.
        let elsewhere = StubTransport([.init(status: 200, body: sessionBody("https://evil.example/x?code=1"))])
        #expect(await LiveWatchWeb.entryURL(api: api(elsewhere), origin: origin, churchSlug: "grace")?
            .absoluteString == publicPage)
    }

    // MARK: Messages

    @Test func onlyTheAPIOriginCanTalkToTheApp() {
        #expect(LiveWatchWeb.isTrustedSender(scheme: "https", host: "faithform.io", port: 0, origin: origin))
        #expect(LiveWatchWeb.isTrustedSender(scheme: "https", host: "FaithForm.io", port: 443, origin: origin))
        #expect(!LiveWatchWeb.isTrustedSender(scheme: "https", host: "js.stripe.com", port: 0, origin: origin))
        #expect(!LiveWatchWeb.isTrustedSender(scheme: "https", host: "faithform.io.evil.example", port: 0, origin: origin))
        #expect(!LiveWatchWeb.isTrustedSender(scheme: "http", host: "faithform.io", port: 0, origin: origin))
        #expect(!LiveWatchWeb.isTrustedSender(scheme: "https", host: "faithform.io", port: 8443, origin: origin))
        #expect(!LiveWatchWeb.isTrustedSender(scheme: nil, host: nil, port: nil, origin: origin))
        let local = URL(string: "http://localhost:3000")!
        #expect(LiveWatchWeb.isTrustedSender(scheme: "http", host: "localhost", port: 3000, origin: local))
        #expect(!LiveWatchWeb.isTrustedSender(scheme: "http", host: "localhost", port: 0, origin: local))
    }

    @Test func parsesTheFourMessages() {
        #expect(LiveWatchWeb.parse(["type": "give"]) == .give)
        #expect(LiveWatchWeb.parse(["type": "close"]) == .close)
        #expect(LiveWatchWeb.parse(["type": "signIn"]) == .signIn)
        #expect(LiveWatchWeb.parse(["type": "openExternal", "url": "https://example.com/a"])
            == .openExternal(URL(string: "https://example.com/a")!))
    }

    @Test func dropsAnythingElse() {
        #expect(LiveWatchWeb.parse("give") == nil)
        #expect(LiveWatchWeb.parse(["kind": "give"]) == nil)
        #expect(LiveWatchWeb.parse(["type": "pay"]) == nil)
        #expect(LiveWatchWeb.parse(["type": "openExternal"]) == nil)
        #expect(LiveWatchWeb.parse(["type": "openExternal", "url": "javascript:alert(1)"]) == nil)
        #expect(LiveWatchWeb.parse(["type": "openExternal", "url": "faithform://church/x"]) == nil)
        #expect(LiveWatchWeb.parse(["type": "openExternal", "url": "file:///etc/passwd"]) == nil)
        #expect(LiveWatchWeb.parse(["type": "openExternal", "url": "/relative"]) == nil)
    }

    // MARK: Navigation

    @Test func thePageStaysAndEverythingElseLeaves() {
        let page = URL(string: "https://faithform.io/live/grace?embed=app")!
        #expect(LiveWatchWeb.decide(url: page, isMainFrame: true, origin: origin) == .allow)
        #expect(LiveWatchWeb.decide(url: URL(string: "about:blank"), isMainFrame: true, origin: origin) == .allow)

        let other = URL(string: "https://example.com/bulletin")!
        #expect(LiveWatchWeb.decide(url: other, isMainFrame: true, origin: origin) == .openExternally(other))
        let mail = URL(string: "mailto:office@example.com")!
        #expect(LiveWatchWeb.decide(url: mail, isMainFrame: true, origin: origin) == .openExternally(mail))
        #expect(LiveWatchWeb.decide(url: URL(string: "javascript:alert(1)"), isMainFrame: true, origin: origin)
            == .cancel)
        #expect(LiveWatchWeb.decide(url: URL(string: "faithform://church/x"), isMainFrame: true, origin: origin)
            == .cancel)
        // A FaithForm giving page never loads in the web view.
        let give = URL(string: "https://faithform.io/give/grace?fund=x")!
        #expect(LiveWatchWeb.decide(url: give, isMainFrame: true, origin: origin) == .giveInApp)
        #expect(LiveWatchWeb.decide(url: give, isMainFrame: nil, origin: origin) == .giveInApp)
        let preview = URL(string: "https://faithform.io/sites/grace/give")!
        #expect(LiveWatchWeb.decide(url: preview, isMainFrame: true, origin: origin) == .giveInApp)
        let lookalike = URL(string: "https://faithform.io/giveaway")!
        #expect(LiveWatchWeb.decide(url: lookalike, isMainFrame: true, origin: origin) == .allow)
        #expect(LiveWatchWeb.decide(url: nil, isMainFrame: true, origin: origin) == .cancel)
    }

    @Test func subFramesAreThePagesBusiness() {
        let stripe = URL(string: "https://js.stripe.com/v3/elements-inner")!
        let youtube = URL(string: "https://www.youtube-nocookie.com/embed/abc")!
        #expect(LiveWatchWeb.decide(url: stripe, isMainFrame: false, origin: origin) == .allow)
        #expect(LiveWatchWeb.decide(url: youtube, isMainFrame: false, origin: origin) == .allow)
    }

    @Test func newWindowsLeaveEvenForThePagesOwnOrigin() {
        let page = URL(string: "https://faithform.io/live/grace")!
        #expect(LiveWatchWeb.decide(url: page, isMainFrame: nil, origin: origin) == .openExternally(page))
        #expect(LiveWatchWeb.decide(url: URL(string: "about:blank"), isMainFrame: nil, origin: origin) == .cancel)
    }
}

package io.faithform.app.media

import io.faithform.app.network.ApiClient
import io.faithform.app.network.ApiEnvironment
import io.faithform.app.network.HttpResponse
import io.faithform.app.network.RecordingTransport
import io.faithform.app.network.TokenProvider
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The live watch page's rules: which address opens, which navigations stay in
 * the app, and which messages from the page the app acts on.
 */
class WatchWebTest {

    private val origin = "https://faithform.test"

    // -- Origin --------------------------------------------------------------

    @Test
    fun `only the exact API origin counts as the app's own page`() {
        assertTrue(WatchWebPolicy.isSameOrigin("https://faithform.test/live/grace?embed=app", origin))
        assertTrue(WatchWebPolicy.isSameOrigin("https://FAITHFORM.test:443/x", origin))
        assertFalse(WatchWebPolicy.isSameOrigin("http://faithform.test/live/grace", origin))
        assertFalse(WatchWebPolicy.isSameOrigin("https://faithform.test:8443/live/grace", origin))
        assertFalse(WatchWebPolicy.isSameOrigin("https://faithform.test.evil.example/live", origin))
        assertFalse(WatchWebPolicy.isSameOrigin("https://evil.example/?u=https://faithform.test", origin))
        assertFalse(WatchWebPolicy.isSameOrigin("https://user@evil.example", origin))
        assertFalse(WatchWebPolicy.isSameOrigin("javascript:alert(1)", origin))
        assertFalse(WatchWebPolicy.isSameOrigin("about:blank", origin))
        assertFalse(WatchWebPolicy.isSameOrigin(null, origin))
        assertFalse(WatchWebPolicy.isSameOrigin("not a url", origin))
    }

    @Test
    fun `a development origin keeps its port`() {
        val dev = "http://10.0.2.2:3000"
        assertTrue(WatchWebPolicy.isSameOrigin("http://10.0.2.2:3000/live/grace", dev))
        assertFalse(WatchWebPolicy.isSameOrigin("http://10.0.2.2/live/grace", dev))
    }

    // -- URL selection -------------------------------------------------------

    @Test
    fun `the page bridge is offered only to the API origin`() {
        assertEquals("https://faithform.io", WatchWebPolicy.bridgeOriginRule("https://faithform.io/"))
        assertEquals("https://faithform.io", WatchWebPolicy.bridgeOriginRule("https://FaithForm.io:443"))
        assertEquals("http://10.0.2.2:3000", WatchWebPolicy.bridgeOriginRule("http://10.0.2.2:3000"))
        assertNull(WatchWebPolicy.bridgeOriginRule("javascript:alert(1)"))
        assertNull(WatchWebPolicy.bridgeOriginRule(""))
    }

    @Test
    fun `the public page is the church's embed page on the API origin`() {
        assertEquals(
            "https://faithform.test/live/grace-chapel?embed=app",
            WatchWebPolicy.publicWatchUrl("https://faithform.test/", "grace-chapel"),
        )
        // A slug is a path segment, never a path.
        assertEquals(
            "https://faithform.test/live/..%2Fadmin?embed=app",
            WatchWebPolicy.publicWatchUrl(origin, "../admin"),
        )
    }

    @Test
    fun `the hand-off is used only when it points at the API origin`() {
        val handoff = "https://faithform.test/api/watch/handoff?code=one-time"
        assertEquals(handoff, WatchWebPolicy.handoffUrl(handoff, origin))
        assertEquals(
            "https://faithform.test/api/watch/handoff?code=x",
            WatchWebPolicy.handoffUrl("/api/watch/handoff?code=x", origin),
        )
        assertNull(WatchWebPolicy.handoffUrl("https://evil.example/handoff", origin))
        assertNull(WatchWebPolicy.handoffUrl("//evil.example/handoff", origin))
        assertNull(WatchWebPolicy.handoffUrl("http://faithform.test/handoff", origin))
        assertNull(WatchWebPolicy.handoffUrl("", origin))
        assertNull(WatchWebPolicy.handoffUrl(null, origin))
    }

    @Test
    fun `without a hand-off the public page opens`() {
        assertEquals(
            "https://faithform.test/live/grace?embed=app",
            WatchWebPolicy.startUrl(null, origin, "grace"),
        )
        assertEquals("https://faithform.test/h", WatchWebPolicy.startUrl("https://faithform.test/h", origin, "grace"))
    }

    @Test
    fun `the watch page is recognised once the hand-off has redirected`() {
        assertTrue(WatchWebPolicy.isWatchPage("https://faithform.test/live/grace?embed=app", origin))
        assertFalse(WatchWebPolicy.isWatchPage("https://faithform.test/api/watch/handoff?code=x", origin))
        assertFalse(WatchWebPolicy.isWatchPage("https://evil.example/live/grace", origin))
    }

    // -- Navigation ----------------------------------------------------------

    @Test
    fun `top-level navigations stay only on the API origin`() {
        // A FaithForm giving page never loads in the web view.
        assertEquals(WatchWebPolicy.Navigation.GIVE_IN_APP, WatchWebPolicy.mainFrameNavigation("https://faithform.test/give/grace", origin))
        assertEquals(WatchWebPolicy.Navigation.GIVE_IN_APP, WatchWebPolicy.mainFrameNavigation("https://faithform.test/sites/grace/give?fund=x", origin))
        assertEquals(WatchWebPolicy.Navigation.STAY, WatchWebPolicy.mainFrameNavigation("https://faithform.test/giveaway", origin))
        assertEquals(WatchWebPolicy.Navigation.STAY, WatchWebPolicy.mainFrameNavigation("https://faithform.test/live/grace?embed=app", origin))
        assertEquals(WatchWebPolicy.Navigation.OPEN_EXTERNALLY, WatchWebPolicy.mainFrameNavigation("https://www.youtube.com/watch?v=x", origin))
        assertEquals(WatchWebPolicy.Navigation.OPEN_EXTERNALLY, WatchWebPolicy.mainFrameNavigation("http://example.org", origin))
        assertEquals(WatchWebPolicy.Navigation.BLOCK, WatchWebPolicy.mainFrameNavigation("intent://scan#Intent;end", origin))
        assertEquals(WatchWebPolicy.Navigation.BLOCK, WatchWebPolicy.mainFrameNavigation("file:///sdcard/x", origin))
        assertEquals(WatchWebPolicy.Navigation.BLOCK, WatchWebPolicy.mainFrameNavigation("javascript:void(0)", origin))
        assertEquals(WatchWebPolicy.Navigation.BLOCK, WatchWebPolicy.mainFrameNavigation(null, origin))
    }

    // -- Messages ------------------------------------------------------------

    @Test
    fun `known messages are read`() {
        assertEquals(WatchWebMessage.Give, WatchWebPolicy.parseMessage("""{"type":"give"}"""))
        assertEquals(WatchWebMessage.Close, WatchWebPolicy.parseMessage("""{"type":"close","extra":1}"""))
        assertEquals(WatchWebMessage.SignIn, WatchWebPolicy.parseMessage("""{"type":"signIn"}"""))
        assertEquals(
            WatchWebMessage.OpenExternal("https://example.org/a?b=c"),
            WatchWebPolicy.parseMessage("""{"type":"openExternal","url":"https://example.org/a?b=c"}"""),
        )
    }

    @Test
    fun `anything else is ignored rather than thrown`() {
        listOf(
            null,
            "",
            "give",
            "[]",
            "null",
            "\"give\"",
            """{"type":"GIVE"}""",
            """{"type":1}""",
            """{"type":null}""",
            """{"type":{"x":"give"}}""",
            """{"type":"pay","amount":10}""",
            """{"kind":"give"}""",
            """{"type":"give"""",
            """{"type":"openExternal"}""",
            """{"type":"openExternal","url":5}""",
            """{"type":"openExternal","url":"javascript:alert(1)"}""",
            """{"type":"openExternal","url":"intent://x#Intent;end"}""",
            """{"type":"openExternal","url":"file:///data/data"}""",
            """{"type":"openExternal","url":"https://"}""",
            """{"type":"close","pad":"${"x".repeat(WatchWebPolicy.MAX_MESSAGE_LENGTH)}"}""",
        ).forEach { raw -> assertNull("expected $raw to be ignored", WatchWebPolicy.parseMessage(raw)) }
    }

    // -- Hand-off request ----------------------------------------------------

    private object Tokens : TokenProvider {
        override suspend fun validAccessToken() = "access-1"
        override suspend fun invalidate() = Unit
    }

    private fun client(vararg responses: HttpResponse): Pair<WatchWebClient, RecordingTransport> {
        val transport = RecordingTransport(responses.toMutableList())
        val api = ApiClient(ApiEnvironment("test", origin), clientBuild = 7, transport = transport, tokens = Tokens)
        return WatchWebClient(api, origin) to transport
    }

    private fun ok(data: String) = HttpResponse(
        200,
        """{"ok":true,"data":$data,"meta":{"apiVersion":"1.0","apiMajor":1,"requestId":"r","minimumSupportedClientBuild":1}}""",
        emptyMap(),
    )

    @Test
    fun `a signed-in start posts the church and opens the one-time address`() = runTest {
        val (client, transport) = client(
            ok("""{"url":"https://faithform.test/api/watch/handoff?code=abc","expiresAt":"2026-12-06T10:02:00Z"}"""),
        )

        val start = client.start("grace")

        assertTrue(start.signedIn)
        assertEquals("https://faithform.test/api/watch/handoff?code=abc", start.url)
        val request = transport.received.single()
        assertEquals("POST", request.method)
        assertEquals("https://faithform.test/api/mobile/v1/watch/session", request.url)
        assertEquals("Bearer access-1", request.headers["Authorization"])
        assertEquals("7", request.headers["X-FaithForm-Client-Build"])
        assertTrue(request.body!!.contains("\"churchSlug\":\"grace\""))
        // The token travels in the header only.
        assertFalse(start.url.contains("access-1"))
        assertFalse(start.toString().contains("code=abc"))
    }

    @Test
    fun `a failed or foreign hand-off falls back to the public page`() = runTest {
        val failure = HttpResponse(
            503,
            """{"ok":false,"error":{"code":"SERVICE_UNAVAILABLE","message":"Down.","retryable":true},"meta":{"apiVersion":"1.0","apiMajor":1,"requestId":"r","minimumSupportedClientBuild":1}}""",
            emptyMap(),
        )
        listOf(
            failure,
            ok("""{"url":"https://evil.example/handoff","expiresAt":"2026-12-06T10:02:00Z"}"""),
            HttpResponse(200, "not json", emptyMap()),
        ).forEach { response ->
            val (client, _) = client(response)
            val start = client.start("grace")
            assertFalse(start.signedIn)
            assertEquals("https://faithform.test/live/grace?embed=app", start.url)
        }
    }
}

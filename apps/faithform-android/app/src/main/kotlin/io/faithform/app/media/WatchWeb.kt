package io.faithform.app.media

import io.faithform.app.contract.WatchSessionRequest
import io.faithform.app.contract.WatchSessionResponse
import io.faithform.app.network.ApiClient
import io.faithform.app.network.FaithFormJson
import io.faithform.app.network.MobileSuccess
import java.net.URI
import java.net.URLEncoder
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * The rules behind the in-app live watch page, kept free of Android so a plain
 * JVM test can hold every one of them.
 *
 * The page is FaithForm's own `/live/<slug>?embed=app`, served from this build's
 * API origin and nowhere else. Everything here answers one of three questions:
 * which address to open, whether a navigation may stay inside the app, and
 * whether a message from the page is one the app will act on.
 */
object WatchWebPolicy {

    /** Messages longer than this are not FaithForm's page talking. */
    const val MAX_MESSAGE_LENGTH = 4_096

    /**
     * True when [url] is on exactly the API origin: same scheme, host and
     * effective port. A look-alike host (`faithform.io.example.com`), another
     * scheme, or another port is a different origin.
     */
    fun isSameOrigin(url: String?, apiOrigin: String): Boolean {
        val candidate = origin(url) ?: return false
        val expected = origin(apiOrigin) ?: return false
        return candidate == expected
    }

    /**
     * The origin rule for the page bridge: `scheme://host`, plus `:port` when it
     * is not the scheme's default. Only frames on exactly this origin get the
     * bridge object, so a YouTube or Stripe frame inside the page never can.
     */
    fun bridgeOriginRule(apiOrigin: String): String? {
        val (scheme, host, port) = origin(apiOrigin) ?: return null
        val default = if (scheme == "https") 443 else 80
        return if (port == default) "$scheme://$host" else "$scheme://$host:$port"
    }

    /** The public watch page, used signed out or when the sign-in hand-off fails. */
    fun publicWatchUrl(apiOrigin: String, churchSlug: String): String =
        "${apiOrigin.trimEnd('/')}/live/${encodeSegment(churchSlug)}?embed=app"

    /**
     * The one-time sign-in address the server returned, made absolute — or null
     * when it does not point at the API origin. A relative path is resolved
     * against the origin; anything on another host is refused, so a response can
     * never steer the web view somewhere else.
     */
    fun handoffUrl(sessionUrl: String?, apiOrigin: String): String? {
        val raw = sessionUrl?.trim().orEmpty()
        if (raw.isEmpty()) return null
        val absolute = when {
            raw.startsWith("//") -> return null
            raw.startsWith("/") -> apiOrigin.trimEnd('/') + raw
            else -> raw
        }
        return absolute.takeIf { isSameOrigin(it, apiOrigin) }
    }

    /** The first address to load: the signed-in hand-off when there is one. */
    fun startUrl(handoff: String?, apiOrigin: String, churchSlug: String): String =
        handoff ?: publicWatchUrl(apiOrigin, churchSlug)

    /** Whether [url] is the watch page itself (the hand-off has finished). */
    fun isWatchPage(url: String?, apiOrigin: String): Boolean {
        if (!isSameOrigin(url, apiOrigin)) return false
        val path = runCatching { URI(url).rawPath }.getOrNull().orEmpty()
        return path.startsWith("/live/")
    }

    enum class Navigation { STAY, GIVE_IN_APP, OPEN_EXTERNALLY, BLOCK }

    /**
     * What to do with a top-level navigation. The API origin stays in the app;
     * any other web address goes to the browser; every other scheme
     * (`intent:`, `javascript:`, `file:`, …) goes nowhere.
     */
    fun mainFrameNavigation(url: String?, apiOrigin: String): Navigation = when {
        isSameOrigin(url, apiOrigin) && isGivingPath(url) -> Navigation.GIVE_IN_APP
        isSameOrigin(url, apiOrigin) -> Navigation.STAY
        externalUrl(url) != null -> Navigation.OPEN_EXTERNALLY
        else -> Navigation.BLOCK
    }

    /**
     * `/give`, `/give/<slug>…`, or a platform site preview's `/sites/<slug>/give…`.
     * A FaithForm giving page never loads inside the web view: card and wallet
     * entry happen only in the app's native giving or in the browser.
     */
    fun isGivingPath(url: String?): Boolean {
        val path = runCatching { URI(url?.trim().orEmpty()).path }.getOrNull() ?: return false
        val parts = path.lowercase().split('/').filter { it.isNotEmpty() }
        if (parts.firstOrNull() == "give") return true
        return parts.size >= 3 && parts[0] == "sites" && parts[2] == "give"
    }

    /** [url] when it is an absolute http(s) address with a host, else null. */
    fun externalUrl(url: String?): String? {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty() || raw.length > 2_048) return null
        val uri = runCatching { URI(raw) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") return null
        if (uri.host.isNullOrBlank()) return null
        return raw
    }

    /**
     * Reads a message the page posted with `FaithFormWatch.postMessage`.
     *
     * Anything that is not a small JSON object with a known `type` is ignored,
     * never thrown: the page is a web page, and the app does not trust its
     * shape.
     */
    fun parseMessage(raw: String?): WatchWebMessage? {
        if (raw == null || raw.length > MAX_MESSAGE_LENGTH) return null
        val json = runCatching { FaithFormJson.parseToJsonElement(raw) }.getOrNull() as? JsonObject
            ?: return null
        val type = (json["type"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
        return when (type) {
            "give" -> WatchWebMessage.Give
            "close" -> WatchWebMessage.Close
            "signIn" -> WatchWebMessage.SignIn
            "openExternal" -> {
                val url = (json["url"] as? JsonPrimitive)?.takeIf { it.isString }?.content
                externalUrl(url)?.let { WatchWebMessage.OpenExternal(it) }
            }
            else -> null
        }
    }

    private fun origin(url: String?): Triple<String, String, Int>? {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return null
        val uri = runCatching { URI(raw) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.lowercase()?.takeIf { it.isNotBlank() } ?: return null
        val port = when {
            uri.port != -1 -> uri.port
            scheme == "https" -> 443
            else -> 80
        }
        return Triple(scheme, host, port)
    }

    private fun encodeSegment(value: String): String =
        URLEncoder.encode(value, Charsets.UTF_8.name()).replace("+", "%20")
}

/** What the watch page may ask the app to do. */
sealed interface WatchWebMessage {
    /** Leave the page and open the app's own Give tab. */
    data object Give : WatchWebMessage

    /** Leave the page. */
    data object Close : WatchWebMessage

    /** The page has no web session; try the sign-in hand-off again. */
    data object SignIn : WatchWebMessage

    /** Open an http(s) address in the browser. */
    data class OpenExternal(val url: String) : WatchWebMessage
}

/**
 * Asks the server for a one-time address that signs the web view in.
 *
 * The answer is a short-lived credential in a URL: it is requested immediately
 * before loading, handed straight to the web view, and never cached, logged or
 * stored. The access token itself only ever travels in the request's
 * Authorization header.
 */
class WatchWebClient(
    private val api: ApiClient,
    /** The only origin the watch page may be shown from. */
    val apiOrigin: String,
) {
    /**
     * The address to open first — the signed-in hand-off, or the public page
     * when the hand-off is unavailable for any reason. [signedIn] is false in
     * that second case, so the screen can offer the hand-off again if the page
     * asks for it.
     */
    suspend fun start(churchSlug: String): Start {
        val handoff = try {
            val result = api.send(
                path = "api/mobile/v1/watch/session",
                serializer = MobileSuccess.serializer(WatchSessionResponse.serializer()),
                method = "POST",
                body = FaithFormJson.encodeToString(
                    WatchSessionRequest.serializer(),
                    WatchSessionRequest(churchSlug = churchSlug),
                ),
            )
            WatchWebPolicy.handoffUrl(result.value?.url, apiOrigin)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }
        return Start(
            url = WatchWebPolicy.startUrl(handoff, apiOrigin, churchSlug),
            signedIn = handoff != null,
        )
    }

    /** Never printed: the url may be a sign-in credential. */
    class Start(val url: String, val signedIn: Boolean) {
        override fun toString(): String = "Start(signedIn=$signedIn)"
    }
}

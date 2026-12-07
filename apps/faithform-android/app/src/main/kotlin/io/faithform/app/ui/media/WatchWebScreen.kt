package io.faithform.app.ui.media

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.MutableContextWrapper
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.faithform.app.BuildConfig
import io.faithform.app.R
import io.faithform.app.WatchingLive
import io.faithform.app.design.FaithFormTokens
import io.faithform.app.design.LocalFaithFormTheme
import io.faithform.app.media.WatchWebClient
import io.faithform.app.media.WatchWebMessage
import io.faithform.app.media.WatchWebPolicy
import io.faithform.app.ui.account.openWebLink
import io.faithform.app.ui.host.rememberSessionModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import io.faithform.app.ui.components.FaithFormButton as Button
import io.faithform.app.ui.components.FaithFormIconButton as IconButton
import io.faithform.app.ui.components.FaithFormOutlinedButton as OutlinedButton

/**
 * A live service on FaithForm's web watch page — video beside Pray, Give,
 * Schedule and Notes — inside the app, already signed in.
 *
 * What "Watch live" opens, from Home or from Watch, drawn over the tabs by
 * `SignedInHost`. The archive, sermons and slides stay native; only the live
 * service is the web page. The app's own player is one tap away from the
 * error state, for a phone whose web view cannot show the page.
 *
 * ## Signing in
 *
 * Immediately before the first load, [WatchWebClient.start] asks the server
 * for a one-time, two-minute address that sets the web session cookie and
 * redirects to `/live/<slug>?embed=app`. That address is never cached or
 * logged, and the access token never appears in a URL. If the hand-off is
 * unavailable, the public page is loaded instead.
 *
 * ## Insets
 *
 * Drawn over the shell, so it owns its insets: the bar pads for the status bar,
 * the page area for the navigation bar and keyboard. The web view itself is
 * handed no window insets, so the page's `env(safe-area-inset-*)` is zero and
 * nothing is padded twice. Full-screen video ignores insets and hides the bars.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WatchWebScreen(
    watching: WatchingLive,
    client: WatchWebClient,
    onClose: () -> Unit,
    onGive: () -> Unit,
    onOpenNativePlayer: () -> Unit,
) {
    val context = LocalContext.current
    val appContext = context.applicationContext
    val activity = context.findHostActivity()
    val theme = LocalFaithFormTheme.current

    // One page per tap on "Watch live", kept across rotation — which matters
    // most when full-screen video turns the phone sideways.
    val holder = rememberSessionModel(
        key = "watch-web|${watching.presentationId}",
        release = { session: WatchWebSession -> session.destroy() },
    ) {
        WatchWebSession(appContext, client.apiOrigin)
    }
    val session = holder.value
    val churchSlug = watching.churchSlug
    LaunchedEffect(holder) { holder.launchOnce("start") { start(client, churchSlug) } }

    val currentOnClose by rememberUpdatedState(onClose)
    val currentOnGive by rememberUpdatedState(onGive)
    DisposableEffect(session, context) {
        session.onOpenExternal = { url -> openWebLink(context, url) }
        session.onMessage = { message ->
            when (message) {
                WatchWebMessage.Give -> currentOnGive()
                WatchWebMessage.Close -> currentOnClose()
                is WatchWebMessage.OpenExternal -> openWebLink(context, message.url)
                // The page has no web session. Only worth acting on when this
                // screen fell back to the public page; otherwise another hand-off
                // would end the same way.
                WatchWebMessage.SignIn -> if (session.canRetrySignIn) {
                    holder.launch { start(client, churchSlug) }
                }
            }
        }
        onDispose {
            session.onMessage = null
            session.onOpenExternal = null
        }
    }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { session.webView?.onResume() }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { session.webView?.onPause() }

    val phase by session.phase.collectAsStateWithLifecycle()
    val progress by session.progress.collectAsStateWithLifecycle()
    val fullScreenView by session.customView.collectAsStateWithLifecycle()
    val generation by session.generation.collectAsStateWithLifecycle()
    val fullScreen = fullScreenView != null

    // True full screen: bars away and sideways while the page's video is full
    // screen, then exactly the orientation the app had before.
    SystemBarsHidden(immersive = fullScreen)
    LaunchedEffect(fullScreen, activity) {
        val host = activity ?: return@LaunchedEffect
        if (fullScreen) {
            if (session.savedOrientation == null) session.savedOrientation = host.requestedOrientation
            host.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            session.savedOrientation?.let { host.requestedOrientation = it }
            session.savedOrientation = null
        }
    }

    // Leaving ends the page and its stream — unless "leaving" is only the
    // window being rebuilt for a rotation.
    DisposableEffect(session) {
        onDispose {
            if (activity?.isChangingConfigurations != true) {
                session.savedOrientation?.let { activity?.requestedOrientation = it }
                session.savedOrientation = null
                session.destroy()
            }
        }
    }

    BackHandler {
        when {
            session.customView.value != null -> session.exitFullScreen()
            phase != WatchWebSession.Phase.FAILED && session.webView?.canGoBack() == true -> session.webView?.goBack()
            else -> onClose()
        }
    }

    Box(Modifier.fillMaxSize().background(theme.palette.background)) {
        Column(
            Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
        ) {
            TopAppBar(
                title = {
                    Text(
                        watching.card.title.ifBlank { stringResource(R.string.live_watch_title) },
                        style = MaterialTheme.typography.titleLarge,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.media_close_player))
                    }
                },
                windowInsets = WindowInsets(0),
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = theme.palette.background,
                    titleContentColor = theme.palette.contentPrimary,
                    navigationIconContentColor = theme.palette.contentPrimary,
                ),
            )
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
            ) {
                // A new generation is a new web view, after the old one's
                // renderer was lost.
                key(generation) {
                    AndroidView(
                        factory = { viewContext ->
                            val host = viewContext.findHostActivity()
                            if (host != null) session.attach(host) else FrameLayout(viewContext)
                        },
                        modifier = Modifier.fillMaxSize(),
                    )
                }
                when (phase) {
                    WatchWebSession.Phase.PREPARING -> PreparingState(Modifier.fillMaxSize().background(theme.palette.background))
                    WatchWebSession.Phase.FAILED -> FailedState(
                        onRetry = { holder.launch { start(client, churchSlug) } },
                        onOpenNativePlayer = onOpenNativePlayer,
                        modifier = Modifier.fillMaxSize().background(theme.palette.background),
                    )
                    WatchWebSession.Phase.LOADING -> if (progress in 1..99) {
                        LinearProgressIndicator(
                            progress = { progress / 100f },
                            modifier = Modifier.fillMaxWidth().align(Alignment.TopCenter),
                            color = theme.palette.brandAccent,
                        )
                    } else {
                        LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth().align(Alignment.TopCenter),
                            color = theme.palette.brandAccent,
                        )
                    }
                    WatchWebSession.Phase.SHOWING -> Unit
                }
            }
        }

        val customView = fullScreenView
        if (customView != null) {
            key(customView) {
                AndroidView(
                    factory = {
                        (customView.parent as? ViewGroup)?.removeView(customView)
                        customView.keepScreenOn = true
                        customView
                    },
                    modifier = Modifier.fillMaxSize().background(Color.Black),
                )
            }
        }
    }
}

@Composable
private fun PreparingState(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .padding(FaithFormTokens.Spacing.lg)
            .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
        verticalArrangement = Arrangement.spacedBy(FaithFormTokens.Spacing.md, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CircularProgressIndicator(color = LocalFaithFormTheme.current.palette.brandAccent)
        Text(
            stringResource(R.string.media_live_connecting),
            style = MaterialTheme.typography.bodyLarge,
            color = LocalFaithFormTheme.current.palette.contentSecondary,
        )
    }
}

@Composable
private fun FailedState(
    onRetry: () -> Unit,
    onOpenNativePlayer: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val theme = LocalFaithFormTheme.current
    Box(modifier, contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier
                .widthIn(max = FaithFormTokens.Layout.contentMaxWidth)
                .padding(horizontal = FaithFormTokens.Layout.screenPaddingHorizontal)
                .semantics { liveRegion = LiveRegionMode.Polite },
            verticalArrangement = Arrangement.spacedBy(FaithFormTokens.Spacing.md),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                stringResource(R.string.live_watch_failed_title),
                style = MaterialTheme.typography.titleLarge,
                color = theme.palette.contentPrimary,
                textAlign = TextAlign.Center,
            )
            Text(
                stringResource(R.string.live_watch_failed_body),
                style = MaterialTheme.typography.bodyLarge,
                color = theme.palette.contentSecondary,
                textAlign = TextAlign.Center,
            )
            Button(onClick = onRetry, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.media_retry))
            }
            OutlinedButton(onClick = onOpenNativePlayer, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.live_watch_use_app_player))
            }
        }
    }
}

/**
 * The web view behind one viewing, and everything it needs to survive a
 * rotation: it is created against a [MutableContextWrapper] whose base is
 * swapped to each new Activity, so the page — and a full-screen video — keeps
 * playing while the window is rebuilt.
 *
 * Main thread only, like every Watch model.
 */
internal class WatchWebSession(
    private val appContext: Context,
    private val apiOrigin: String,
) {
    enum class Phase { PREPARING, LOADING, SHOWING, FAILED }

    private val contextWrapper = MutableContextWrapper(appContext)

    var webView: WebView? = null
        private set

    private val _phase = MutableStateFlow(Phase.PREPARING)
    val phase: StateFlow<Phase> = _phase.asStateFlow()

    private val _progress = MutableStateFlow(0)
    val progress: StateFlow<Int> = _progress.asStateFlow()

    private val _customView = MutableStateFlow<View?>(null)
    val customView: StateFlow<View?> = _customView.asStateFlow()
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    /** Bumped when a lost renderer forces a new web view. */
    private val _generation = MutableStateFlow(0)
    val generation: StateFlow<Int> = _generation.asStateFlow()

    /** The orientation to return to when full screen ends. */
    var savedOrientation: Int? = null

    var onMessage: ((WatchWebMessage) -> Unit)? = null
    var onOpenExternal: ((String) -> Unit)? = null

    /** Whether the page on screen was opened without the sign-in hand-off. */
    private var signedIn = false
    private var pendingUrl: String? = null
    private var clearHistoryWhenShown = false
    private var mainFrameFailed = false
    private var creationFailed = false
    private var destroyed = false

    val canRetrySignIn: Boolean get() = !signedIn && !destroyed && _phase.value != Phase.PREPARING

    /** Requests a fresh hand-off and loads it — first open, Retry, or the page asking to sign in. */
    suspend fun start(client: WatchWebClient, churchSlug: String) {
        if (destroyed) return
        _phase.value = Phase.PREPARING
        val start = client.start(churchSlug)
        if (destroyed) return
        signedIn = start.signedIn
        load(start.url)
    }

    private fun load(url: String) {
        mainFrameFailed = false
        clearHistoryWhenShown = true
        _progress.value = 0
        _phase.value = Phase.LOADING
        val view = webView
        when {
            view != null -> view.loadUrl(url)
            creationFailed -> _phase.value = Phase.FAILED
            else -> pendingUrl = url
        }
    }

    /** The web view for [activity]'s window, created the first time. */
    fun attach(activity: Activity): View {
        if (destroyed) return FrameLayout(activity)
        contextWrapper.baseContext = activity
        val view = webView ?: create() ?: run {
            creationFailed = true
            pendingUrl = null
            _phase.value = Phase.FAILED
            return FrameLayout(activity)
        }
        (view.parent as? ViewGroup)?.removeView(view)
        pendingUrl?.let { url ->
            pendingUrl = null
            view.loadUrl(url)
        }
        return view
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun create(): WebView? {
        val view = try {
            WebView(contextWrapper)
        } catch (_: Exception) {
            // No web view provider, or one mid-update. The error state offers
            // the app's own player.
            return null
        }
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            setSupportMultipleWindows(false)
            userAgentString = "$userAgentString FaithFormApp/Android"
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            // Stripe and YouTube iframes keep their own cookies.
            setAcceptThirdPartyCookies(view, true)
        }
        // The page area is already padded for the system bars and keyboard;
        // a web view that saw the insets too would pad for them again.
        ViewCompat.setOnApplyWindowInsetsListener(view) { _, _ -> WindowInsetsCompat.CONSUMED }
        view.keepScreenOn = true
        view.setBackgroundColor(android.graphics.Color.TRANSPARENT)
        view.webViewClient = Client()
        view.webChromeClient = Chrome()
        installBridge(view)
        webView = view
        return view
    }

    /** Leaves full-screen video, as the back gesture does. */
    fun exitFullScreen() {
        val callback = customViewCallback
        customViewCallback = null
        _customView.value = null
        callback?.onCustomViewHidden()
    }

    /** Ends the page. Safe to call more than once. */
    fun destroy() {
        if (destroyed) return
        destroyed = true
        onMessage = null
        onOpenExternal = null
        exitFullScreen()
        releaseWebView()
        contextWrapper.baseContext = appContext
    }

    private fun releaseWebView() {
        val view = webView ?: return
        webView = null
        (view.parent as? ViewGroup)?.removeView(view)
        view.stopLoading()
        if (bridgeInstalled) {
            runCatching { WebViewCompat.removeWebMessageListener(view, BRIDGE_NAME) }
            bridgeInstalled = false
        }
        view.webChromeClient = null
        view.webViewClient = WebViewClient()
        view.destroy()
    }

    /** Called on the main thread with a message already parsed. */
    private fun deliver(message: WatchWebMessage) {
        val view = webView ?: return
        // Only FaithForm's own page may ask. Checked here, on the main thread,
        // against what the web view is showing now.
        if (!WatchWebPolicy.isSameOrigin(view.url, apiOrigin)) return
        onMessage?.invoke(message)
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false
            val url = request.url?.toString()
            return when (WatchWebPolicy.mainFrameNavigation(url, apiOrigin)) {
                WatchWebPolicy.Navigation.STAY -> false
                WatchWebPolicy.Navigation.OPEN_EXTERNALLY -> {
                    url?.let { onOpenExternal?.invoke(it) }
                    true
                }
                WatchWebPolicy.Navigation.GIVE_IN_APP -> {
                    deliver(WatchWebMessage.Give)
                    true
                }
                WatchWebPolicy.Navigation.BLOCK -> true
            }
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            mainFrameFailed = false
            if (_phase.value != Phase.PREPARING) _phase.value = Phase.LOADING
        }

        override fun onPageFinished(view: WebView, url: String?) {
            // The hand-off address is spent; Back must not return to it.
            if (clearHistoryWhenShown && WatchWebPolicy.isWatchPage(url, apiOrigin)) {
                clearHistoryWhenShown = false
                view.clearHistory()
            }
            if (mainFrameFailed) {
                _phase.value = Phase.FAILED
            } else if (_phase.value == Phase.LOADING) {
                _phase.value = Phase.SHOWING
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                mainFrameFailed = true
                _phase.value = Phase.FAILED
            }
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
            if (request.isForMainFrame && errorResponse.statusCode >= 500) {
                mainFrameFailed = true
                _phase.value = Phase.FAILED
            }
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // The view is unusable now. Drop it; Retry builds a new one.
            if (view === webView) {
                _customView.value = null
                customViewCallback = null
                releaseWebView()
                if (!destroyed) {
                    _phase.value = Phase.FAILED
                    _generation.value += 1
                }
            }
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            _progress.value = newProgress
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (_customView.value != null) {
                callback.onCustomViewHidden()
                return
            }
            customViewCallback = callback
            _customView.value = view
        }

        override fun onHideCustomView() {
            customViewCallback = null
            _customView.value = null
        }

        // No grey play-button placeholder before the video's first frame.
        override fun getDefaultVideoPoster(): Bitmap =
            Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)

        // Keep the page's console out of a release build's log.
        override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean = !BuildConfig.DEBUG
    }

    /**
     * `window.FaithFormWatch.postMessage(json)`. Called on a web view thread:
     * parses defensively there, then acts only on the main thread and only
     * while the page is on the API origin.
     */
    private var bridgeInstalled = false

    /**
     * `window.FaithFormWatch.postMessage(json)` for the page. Unlike a
     * JavaScript interface, a web message listener is injected only into frames
     * on the API origin, and each call says which origin and frame sent it, so
     * an embedded YouTube or Stripe frame can neither see nor call it. On a web
     * view too old for listeners there is no bridge at all; the page then tells
     * people to use the app's own Give tab and close button.
     */
    private fun installBridge(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val rule = WatchWebPolicy.bridgeOriginRule(apiOrigin) ?: return
        val installed = runCatching {
            WebViewCompat.addWebMessageListener(view, BRIDGE_NAME, setOf(rule)) { _, message, _, isMainFrame, _ ->
                // Called on the main thread.
                if (!isMainFrame) return@addWebMessageListener
                val parsed = WatchWebPolicy.parseMessage(message.data) ?: return@addWebMessageListener
                deliver(parsed)
            }
        }
        bridgeInstalled = installed.isSuccess
    }

    private companion object {
        const val BRIDGE_NAME = "FaithFormWatch"
    }
}

/**
 * Forgets every web session the watch page left behind — its cookies and its
 * page storage. Run with the rest of sign-out, so the next account never opens
 * the page as the previous one.
 */
suspend fun clearWatchWebData() {
    withContext(Dispatchers.Main) {
        runCatching {
            CookieManager.getInstance().removeAllCookies(null)
            CookieManager.getInstance().flush()
            WebStorage.getInstance().deleteAllData()
        }
    }
}

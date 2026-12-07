import Foundation

/// Strings for the live watch web view. Kept beside `Strings.swift`, like
/// `MediaStrings.swift`, so it can land independently; Android's watch web
/// view should carry the same keys. Close, Try again and the connecting line
/// reuse the live player's existing strings.
extension L {
    public static var liveWatchFailedTitle: String {
        t("live_watch_failed_title", "The service page didn't load")
    }
    public static var liveWatchFailedBody: String {
        t("live_watch_failed_body", "Check your connection and try again, or watch in the app's player.")
    }
    public static var liveWatchUseAppPlayer: String {
        t("live_watch_use_app_player", "Watch in the app's player")
    }
}

package org.iloni.dial;

import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final long LAUNCH_TIMEOUT_MS = 3000;
    private static final int LARGEST_FONT = 26;

    private final Handler mainThread = new Handler(Looper.getMainLooper());
    private final Runnable launchTimeout = this::finishLaunch;
    private boolean launching = true;
    private LaunchScreenAnimation launchScreen;
    private ResumeRepaint resumeRepaint;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        int icon = AppIcons.launchIndex(this, getIntent().getComponent());
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            getTheme().applyStyle(AppIcons.compatSplashIcon(icon), true);
        }
        // Holding the system's first frame would also stop the WebView drawing underneath it.
        SplashScreen.installSplashScreen(this).setOnExitAnimationListener(provider -> {
            launchScreen = new LaunchScreenAnimation(this, provider, AppIcons.glowColor(this, icon));
            if (launching) launchScreen.breathe();
            else launchScreen.finish();
        });
        mainThread.postDelayed(launchTimeout, LAUNCH_TIMEOUT_MS);
        registerPlugin(StorageCopyPlugin.class);
        registerPlugin(LaunchScreenPlugin.class);
        registerPlugin(HapticFeedbackPlugin.class);
        registerPlugin(RingerModePlugin.class);
        registerPlugin(KeyboardInsetsPlugin.class);
        registerPlugin(AppIconsPlugin.class);
        registerPlugin(AppUpdatesPlugin.class);
        super.onCreate(savedInstanceState);
        // Without a WebView, as while it is being updated, Capacitor says so on a page of its own.
        if (getBridge() == null) {
            finishLaunch();
            return;
        }
        // Nested CSS scrollers own the page's scrollbars.
        WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(getColor(R.color.splashBackground));
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        applyFontScale(webView, getResources().getConfiguration());
        resumeRepaint = new ResumeRepaint(webView);
    }

    /**
     * The system's font size as a browser's own setting. The WebView's text zoom, which it starts
     * with, enlarges the text alone: the title and the timer outgrew their places. Beyond the
     * largest size, a folded phone is too narrow for a dose between its buttons.
     */
    private static void applyFontScale(WebView webView, Configuration config) {
        webView.getSettings().setTextZoom(100);
        webView.getSettings().setDefaultFontSize(Math.min(Math.round(16 * config.fontScale), LARGEST_FONT));
    }

    @Override
    public void onResume() {
        super.onResume();
        if (resumeRepaint != null) resumeRepaint.resumed();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && resumeRepaint != null) resumeRepaint.focused();
    }

    @Override
    public void onStop() {
        super.onStop();
        if (resumeRepaint != null) resumeRepaint.stopped();
    }

    /** What a restart would have brought along: the manifest keeps the activity through all of these. */
    @Override
    public void onConfigurationChanged(@NonNull Configuration config) {
        super.onConfigurationChanged(config);
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(getColor(R.color.splashBackground));
        applyFontScale(webView, config);
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (resumeRepaint != null) resumeRepaint.trimmed(level);
    }

    void onLaunchPageReady() {
        runOnUiThread(() -> {
            if (!launching || isDestroyed()) return;
            // The JS frame can finish before the WebView compositor has a frame to reveal.
            getBridge().getWebView().postVisualStateCallback(0, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    finishLaunch();
                }
            });
        });
    }

    private void finishLaunch() {
        if (!launching) return;
        launching = false;
        mainThread.removeCallbacks(launchTimeout);
        if (launchScreen != null) launchScreen.finish();
    }

    @Override
    public void onDestroy() {
        launching = false;
        mainThread.removeCallbacks(launchTimeout);
        if (launchScreen != null) launchScreen.cancel();
        if (resumeRepaint != null) resumeRepaint.destroyed();
        super.onDestroy();
    }
}

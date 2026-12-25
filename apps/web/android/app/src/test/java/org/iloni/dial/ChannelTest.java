package org.iloni.dial;

import static org.junit.Assert.*;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class ChannelTest {
    private final Context context = RuntimeEnvironment.getApplication();

    @Test
    public void eachChannelInstallsBesideTheOthersUnderItsOwnName() {
        String channel = System.getProperty("dial.channel");
        assertNotNull(channel);
        boolean stable = channel.equals("stable");
        assertEquals(stable ? "org.iloni.dial" : "org.iloni.dial." + channel, context.getPackageName());
        String name = stable ? "Dial" : channel.equals("preview") ? "Dial Preview" : "Dial Dev";
        assertEquals(name, context.getString(R.string.app_name));
    }

    @Test
    public void foldingTurningAndSplittingTheScreenKeepTheActivity() throws Exception {
        ActivityInfo activity = context.getPackageManager().getActivityInfo(
            new ComponentName(context.getPackageName(), "org.iloni.dial.MainActivity"),
            PackageManager.MATCH_DISABLED_COMPONENTS
        );
        int kept = ActivityInfo.CONFIG_SCREEN_SIZE | ActivityInfo.CONFIG_SMALLEST_SCREEN_SIZE
            | ActivityInfo.CONFIG_SCREEN_LAYOUT | ActivityInfo.CONFIG_ORIENTATION | ActivityInfo.CONFIG_DENSITY
            | ActivityInfo.CONFIG_COLOR_MODE | ActivityInfo.CONFIG_TOUCHSCREEN | ActivityInfo.CONFIG_KEYBOARD
            | ActivityInfo.CONFIG_KEYBOARD_HIDDEN | ActivityInfo.CONFIG_NAVIGATION | ActivityInfo.CONFIG_UI_MODE
            | ActivityInfo.CONFIG_FONT_SCALE | ActivityInfo.CONFIG_FONT_WEIGHT_ADJUSTMENT | ActivityInfo.CONFIG_LOCALE
            | ActivityInfo.CONFIG_LAYOUT_DIRECTION | ActivityInfo.CONFIG_GRAMMATICAL_GENDER;
        assertEquals(kept, activity.configChanges & kept);
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, activity.screenOrientation);
    }
}

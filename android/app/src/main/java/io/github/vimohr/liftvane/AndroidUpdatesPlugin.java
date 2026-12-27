package io.github.vimohr.liftvane;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

@CapacitorPlugin(name = "AndroidUpdates")
public class AndroidUpdatesPlugin extends Plugin {
    @SuppressWarnings("deprecation")
    @PluginMethod
    public void getInstalledApp(PluginCall call) {
        try {
            PackageManager manager = getContext().getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo info = manager.getPackageInfo(getContext().getPackageName(), flags);
            Signature[] signers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.signingInfo.getApkContentsSigners() : info.signatures;
            // This app uses one permanent key. Key rotation needs a separate migration plan.
            if (signers == null || signers.length != 1) {
                call.reject("The installed app must have exactly one signing certificate.");
                return;
            }
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(signers[0].toByteArray());
            StringBuilder fingerprint = new StringBuilder();
            for (byte value : digest) fingerprint.append(String.format("%02x", value & 0xff));
            JSObject result = new JSObject();
            result.put("applicationId", info.packageName);
            result.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
            result.put("versionName", info.versionName);
            result.put("signingCertificateSha256", fingerprint.toString());
            result.put("sdkVersion", Build.VERSION.SDK_INT);
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException | NoSuchAlgorithmException error) {
            call.reject("Could not verify the installed app.", error);
        }
    }

    @PluginMethod
    public void openDownload(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("A download URL is required.");
            return;
        }
        Uri uri = Uri.parse(url);
        String prefix = "/" + BuildConfig.UPDATE_REPOSITORY + "/releases/download/";
        if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost())
            || uri.getPort() != -1 || uri.getUserInfo() != null
            || uri.getQuery() != null || uri.getFragment() != null
            || uri.getPath() == null || !uri.getPath().startsWith(prefix)
            || !uri.getPath().endsWith(".apk")) {
            call.reject("The download must be an APK from the configured GitHub repository.");
            return;
        }
        try {
            // Android's installer validates the APK's actual signature and keeps app data.
            // No uninstall, data-clearing, or install-package permission is used here.
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri));
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("No browser is available to download the update.", error);
        }
    }
}

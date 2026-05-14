package com.mvpmap.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Log;
import android.webkit.PermissionRequest;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.util.Arrays;

public class MainActivity extends BridgeActivity {

	private static final String TAG = "MainActivity";
	private static final int CAMERA_PERMISSION_REQUEST_CODE = 12001;
	private PermissionRequest pendingPermissionRequest;

	@Override
	protected void onCreate(Bundle savedInstanceState) {
		super.onCreate(savedInstanceState);

		if (bridge != null && bridge.getWebView() != null) {
			bridge.getWebView().setWebChromeClient(new CameraPermissionWebChromeClient(bridge));
		}
	}

	@Override
	public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
		if (requestCode == CAMERA_PERMISSION_REQUEST_CODE) {
			boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
			if (pendingPermissionRequest != null) {
				if (granted) {
					pendingPermissionRequest.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
					Log.d(TAG, "WEBVIEW_PERMISSION_GRANTED_VIDEO");
				} else {
					pendingPermissionRequest.deny();
					Log.d(TAG, "WEBVIEW_PERMISSION_DENIED");
				}
				pendingPermissionRequest = null;
			}
			return;
		}

		super.onRequestPermissionsResult(requestCode, permissions, grantResults);
	}

	private class CameraPermissionWebChromeClient extends BridgeWebChromeClient {

		CameraPermissionWebChromeClient(Bridge bridge) {
			super(bridge);
		}

		@Override
		public void onPermissionRequest(final PermissionRequest request) {
			final String[] resources = request.getResources();
			final boolean wantsVideo = Arrays.asList(resources).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);

			Log.d(TAG, "WEBVIEW_PERMISSION_REQUEST");

			if (!wantsVideo) {
				super.onPermissionRequest(request);
				return;
			}

			runOnUiThread(() -> {
				boolean cameraGranted =
					ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;

				if (cameraGranted) {
					request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
					Log.d(TAG, "WEBVIEW_PERMISSION_GRANTED_VIDEO");
					return;
				}

				pendingPermissionRequest = request;
				ActivityCompat.requestPermissions(
					MainActivity.this,
					new String[] { Manifest.permission.CAMERA },
					CAMERA_PERMISSION_REQUEST_CODE
				);
			});
		}
	}
}

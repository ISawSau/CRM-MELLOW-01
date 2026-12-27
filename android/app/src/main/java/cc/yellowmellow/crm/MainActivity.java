package cc.yellowmellow.crm;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * La app de Android (D-101): una WebView con la misma interfaz que el escritorio, servida por
 * el motor desde 127.0.0.1. La WebView solo carga esa dirección; cualquier otro enlace se abre
 * en el navegador del sistema.
 */
public class MainActivity extends Activity implements NativeChannel.Handler {
    private static final String TAG = "CRM-Mellow";
    private static final int REQ_FILES = 1;
    private static final int REQ_SAVE = 2;
    private static final long CLIPBOARD_CLEAR_MS = 60_000;
    private static final int REQ_NOTIFY = 3;
    private static final String NOTIFY_CHANNEL = "avisos";
    /** Respuesta del instalador de paquetes al instalar una versión nueva (D-120). */
    private static final String ACTION_INSTALL_STATUS = "cc.yellowmellow.crm.INSTALL_STATUS";
    private boolean askedNotify = false;
    /** Leyendo un libro (D-123): los botones de volumen pasan página. */
    private boolean volumeKeys = false;
    private int nextNotifyId = 1;
    /** Minutos que sigue desbloqueada tras salir y el texto del aviso (los da el motor). */
    private static int awayMinutes = 0;
    private static String awayText = "";

    private final Handler ui = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    /** Guardados pendientes: código de petición del selector → {id, ruta}. */
    private final Map<Integer, String[]> pendingSaves = new HashMap<>();
    private int nextSaveCode = 100;

    private final BroadcastReceiver screenOff = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            // Como al bloquear la sesión en escritorio: se sube lo pendiente y se bloquea.
            NativeChannel.notifyAsync("/native/lock");
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Sin capturas de pantalla ni miniatura en «Recientes»: la app muestra datos privados.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(0x0b, 0x08, 0x07));
        TextView loading = new TextView(this);
        loading.setText(R.string.loading);
        loading.setTextColor(Color.rgb(0xf2, 0xa6, 0x5a));
        loading.setGravity(android.view.Gravity.CENTER);
        root.addView(loading, new FrameLayout.LayoutParams(-1, -1));
        // De borde a borde: las barras del sistema y el teclado se respetan con relleno.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                            | WindowInsets.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);

        registerReceiver(screenOff, new IntentFilter(Intent.ACTION_SCREEN_OFF));

        // Autoprueba del motor (la usa el CI en el emulador): adb shell am start … --ez autoprueba true
        final boolean selfTest = getIntent().getBooleanExtra("autoprueba", false);
        new Thread(() -> {
            try {
                NodeRunner.start(this, selfTest);
                ui.post(this::showWebView);
            } catch (Exception e) {
                Log.e(TAG, "No se ha podido arrancar el motor", e);
                ui.post(() -> loading.setText(R.string.start_failed));
            }
        }, "arranque").start();
    }

    private void showWebView() {
        if (isFinishing() || isDestroyed()) return;
        String origin = "http://127.0.0.1:" + NodeRunner.port();
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.removeAllCookies(null);
        cookies.setCookie(origin, "crm=" + NodeRunner.token() + "; Path=/; HttpOnly; SameSite=Strict");
        cookies.flush();

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(0x0b, 0x08, 0x07));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setSafeBrowsingEnabled(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                switch (Navigation.decide(url, origin, request.isForMainFrame())) {
                    case LOAD:
                        return false;
                    case EXTERNAL:
                        openExternal(url);
                        return true;
                    default:
                        return true;
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Si el motor de la WebView se cae, se vuelve a crear en lugar de cerrar la app.
                root.removeView(web);
                web.destroy();
                web = null;
                setReading(false, false);
                showWebView();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(intent, REQ_FILES);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(origin + "/");
        NativeChannel.attach(this);
    }

    @Override
    public void onRequest(JSONObject req) {
        String id = req.optString("id");
        String kind = req.optString("kind");
        ui.post(() -> {
            switch (kind) {
                case "open":
                    openExternal(req.optString("url"));
                    background(() -> NativeChannel.reply(id, true));
                    break;
                case "clipboard":
                    copy(req.optString("text"), req.optBoolean("secret"));
                    background(() -> NativeChannel.reply(id, true));
                    break;
                case "save":
                    save(id, req.optString("path"), req.optString("name"));
                    break;
                case "notify":
                    notifyUser(req.optString("title"), req.optString("body"));
                    background(() -> NativeChannel.reply(id, true));
                    break;
                case "installApk":
                    installApk(id, req.optString("path"));
                    break;
                case "reading":
                    // Lector de la biblioteca (D-123).
                    setReading(req.optBoolean("on"), req.optBoolean("volumeKeys"));
                    background(() -> NativeChannel.reply(id, true));
                    break;
                case "speak":
                    // Leer en voz alta (D-137): contesta al acabar la frase.
                    if (voice == null) voice = new Voice(this);
                    voice.speak(req.optString("text"), req.optString("lang"),
                            (float) req.optDouble("rate", 1),
                            (r) -> background(() -> NativeChannel.reply(id, r)));
                    break;
                case "stopSpeaking":
                    if (voice != null) voice.stop();
                    background(() -> NativeChannel.reply(id, true));
                    break;
                case "awake":
                    // Sincronizando con la nube (D-124): que el móvil no se bloquee a mitad.
                    awake = req.optBoolean("on");
                    updateKeepScreenOn();
                    background(() -> NativeChannel.reply(id, true));
                    break;
                case "busy":
                    // Conectar con Google: la app no se congela ni pierde la red al pasar
                    // al navegador (D-118).
                    if (req.optBoolean("on"))
                        BusyService.hold(this, BusyService.WORK, req.optString("text"), 0);
                    else BusyService.release(this, BusyService.WORK);
                    background(() -> NativeChannel.reply(id, true));
                    break;
                case "network":
                    // ¿Datos móviles (red de pago por uso)? Entonces solo viajan los cambios (D-131).
                    background(() -> NativeChannel.reply(id, isMetered()));
                    break;
                case "guard":
                    // Cuánto sigue desbloqueada tras salir (D-130); 0: se bloquea al salir.
                    awayMinutes = req.optInt("minutes");
                    awayText = req.optString("text");
                    BusyService.setLockLabel(req.optString("lock"));
                    if (awayMinutes <= 0) BusyService.release(this, BusyService.AWAY);
                    background(() -> NativeChannel.reply(id, true));
                    break;
                default:
                    background(() -> NativeChannel.reply(id, null));
            }
        });
    }

    /**
     * Aviso del sistema (fase 14): el motor solo manda recuentos («2 avisos nuevos»), así que
     * no se guarda en el sistema nada de la bóveda. En Android 13 o posterior se pide permiso
     * la primera vez; si no se da, no se avisa.
     */
    private void notifyUser(String title, String body) {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            if (!askedNotify) {
                askedNotify = true;
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
            }
            return;
        }
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(
                NOTIFY_CHANNEL, getString(R.string.notify_channel),
                NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, NOTIFY_CHANNEL)
                .setSmallIcon(R.drawable.ic_aviso)
                .setContentTitle(title)
                .setContentText(body)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build();
        nm.notify(nextNotifyId++, n);
    }

    private static void background(Runnable r) {
        new Thread(r, "respuesta").start();
    }

    /** La red activa es de pago por uso (datos móviles o un punto de acceso, D-131). */
    private boolean isMetered() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return caps == null
                    || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
        } catch (Exception e) {
            // Sin poder saberlo, como si fueran datos móviles: mejor no gastar.
            return true;
        }
    }

    /** Solo https y mailto, en la app que el sistema tenga para ello. */
    private void openExternal(String raw) {
        Uri uri = Uri.parse(raw);
        String scheme = uri.getScheme();
        if (!"https".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (Exception e) {
            Log.w(TAG, "No hay ninguna app para abrir el enlace");
        }
    }

    private void copy(String text, boolean secret) {
        ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        ClipData clip = ClipData.newPlainText("Mellow Reader", text);
        if (secret) {
            // Android no lo muestra en la vista previa del portapapeles.
            PersistableBundle extras = new PersistableBundle();
            extras.putBoolean(Build.VERSION.SDK_INT >= 33
                    ? ClipDescription.EXTRA_IS_SENSITIVE : "android.content.extra.IS_SENSITIVE", true);
            clip.getDescription().setExtras(extras);
        }
        cm.setPrimaryClip(clip);
        if (secret) {
            ui.postDelayed(() -> {
                ClipData now = cm.getPrimaryClip();
                if (now != null && now.getItemCount() > 0
                        && text.contentEquals(now.getItemAt(0).coerceToText(this)))
                    cm.clearPrimaryClip();
            }, CLIPBOARD_CLEAR_MS);
        }
    }

    private void save(String id, String path, String name) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(name);
        String mime = ext == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime != null ? mime : "application/octet-stream")
                .putExtra(Intent.EXTRA_TITLE, name);
        int code = nextSaveCode++;
        pendingSaves.put(code, new String[]{id, path});
        try {
            startActivityForResult(intent, code);
        } catch (Exception e) {
            pendingSaves.remove(code);
            background(() -> NativeChannel.reply(id, null));
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILES) {
            if (fileCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    ClipData c = data.getClipData();
                    result = new Uri[c.getItemCount()];
                    for (int i = 0; i < c.getItemCount(); i++) result[i] = c.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
            return;
        }
        String[] pending = pendingSaves.remove(requestCode);
        if (pending == null) return;
        final String id = pending[0];
        final File file = new File(pending[1]);
        final Uri target = resultCode == RESULT_OK && data != null ? data.getData() : null;
        background(() -> {
            if (target == null) {
                NativeChannel.reply(id, null);
                return;
            }
            try (InputStream in = new FileInputStream(file);
                 OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                NativeChannel.reply(id, displayName(target));
            } catch (Exception e) {
                Log.w(TAG, "No se ha podido guardar el archivo");
                NativeChannel.reply(id, null);
            }
        });
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
            // Sin nombre: se usa la dirección.
        }
        return uri.getLastPathSegment();
    }

    /** La pantalla sigue encendida mientras se lee o se sincroniza (D-123, D-124). */
    private boolean reading = false;
    private boolean awake = false;
    private Voice voice = null;

    private void updateKeepScreenOn() {
        if (reading || awake) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /**
     * Leyendo un libro (D-123): la pantalla no se apaga sola, las barras del sistema se
     * ocultan (vuelven deslizando desde el borde) y, si se pide, los botones de volumen
     * pasan página.
     */
    private void setReading(boolean on, boolean volume) {
        volumeKeys = on && volume;
        reading = on;
        updateKeepScreenOn();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                if (on) {
                    c.setSystemBarsBehavior(
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    c.hide(WindowInsets.Type.systemBars());
                } else {
                    c.show(WindowInsets.Type.systemBars());
                }
            }
        }
    }

    private static boolean isVolumeKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || keyCode == KeyEvent.KEYCODE_VOLUME_UP;
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (volumeKeys && web != null && isVolumeKey(keyCode)) {
            String key = keyCode == KeyEvent.KEYCODE_VOLUME_DOWN ? "down" : "up";
            web.evaluateJavascript(
                    "window.__crmVolume ? String(window.__crmVolume('" + key + "')) : 'false'",
                    null);
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (volumeKeys && isVolumeKey(keyCode)) return true;
        return super.onKeyUp(keyCode, event);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        // La interfaz decide: cierra el diálogo o panel abierto; si no hay nada, la app pasa
        // a segundo plano (sin cerrarse: el motor sigue y la bóveda no se cierra a medias).
        web.evaluateJavascript("window.__crmBack ? String(window.__crmBack()) : 'false'", (r) -> {
            if (!"\"true\"".equals(r)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onStart() {
        super.onStart();
        // De vuelta a la vista: el motor trae lo nuevo de los otros equipos (D-125).
        NativeChannel.notifyAsync("/native/foreground");
    }

    /**
     * Al salir (Recientes, otra app, pantalla apagada) con la bóveda abierta: el servicio en
     * primer plano mantiene vivo el motor durante el plazo (D-130). Se pide aquí, con la app
     * aún a la vista, porque Android no deja empezarlo desde segundo plano.
     */
    @Override
    protected void onPause() {
        super.onPause();
        if (awayMinutes > 0)
            BusyService.hold(this, BusyService.AWAY, awayText, (awayMinutes + 1) * 60_000L);
    }

    @Override
    protected void onResume() {
        super.onResume();
        BusyService.release(this, BusyService.AWAY);
    }

    @Override
    protected void onStop() {
        super.onStop();
        NativeChannel.notifyAsync("/native/background");
    }

    /**
     * Actualizar desde la app (D-120): instala el APK que ha bajado y comprobado el motor con
     * el instalador de paquetes de Android, que pide confirmación. Antes, Android tiene que
     * permitir a esta app instalar apps; si no, se abre ese ajuste y se avisa al motor.
     */
    private void installApk(String id, String path) {
        if (!getPackageManager().canRequestPackageInstalls()) {
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                Log.w(TAG, "No se ha podido abrir el ajuste de instalar apps");
            }
            background(() -> NativeChannel.reply(id, "permission"));
            return;
        }
        final File file = new File(path);
        try {
            // Solo APKs de la carpeta de actualizaciones, donde los deja el motor.
            String dir = new File(getCacheDir(), "actualizacion").getCanonicalPath();
            if (!file.getCanonicalPath().startsWith(dir + File.separator) || !file.isFile())
                throw new IOException("Ruta no válida");
        } catch (IOException e) {
            background(() -> NativeChannel.reply(id, null));
            return;
        }
        background(() -> {
            try {
                PackageInstaller installer = getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                        PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(getPackageName());
                int session = installer.createSession(params);
                try (PackageInstaller.Session s = installer.openSession(session)) {
                    try (InputStream in = new FileInputStream(file);
                         OutputStream out = s.openWrite("crm-mellow.apk", 0, file.length())) {
                        byte[] buf = new byte[256 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        s.fsync(out);
                    }
                    Intent status = new Intent(this, MainActivity.class)
                            .setAction(ACTION_INSTALL_STATUS)
                            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    // Mutable: el instalador añade el resultado a esta intención.
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT
                            | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    s.commit(PendingIntent.getActivity(this, session, status, flags).getIntentSender());
                }
                NativeChannel.reply(id, "installing");
            } catch (Exception e) {
                Log.w(TAG, "No se ha podido instalar la versión nueva", e);
                NativeChannel.reply(id, null);
            }
        });
    }

    /**
     * El botón «Volver a Mellow Reader» de la página de Google trae la app al frente. También
     * llega aquí la respuesta del instalador: si pide confirmación, se le muestra al usuario.
     */
    @Override
    @SuppressWarnings("deprecation")
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (!ACTION_INSTALL_STATUS.equals(intent.getAction())) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = Build.VERSION.SDK_INT >= 33
                    ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                    : intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                try {
                    startActivity(confirm);
                } catch (Exception e) {
                    Log.w(TAG, "No se ha podido pedir confirmación para instalar");
                }
            }
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            Log.w(TAG, "Instalación no completada: " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        }
    }

    @Override
    protected void onDestroy() {
        unregisterReceiver(screenOff);
        NativeChannel.detach(this);
        if (voice != null) voice.shutdown("stopped");
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}

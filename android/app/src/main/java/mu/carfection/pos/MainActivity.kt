package mu.carfection.pos

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.CompositionLocalProvider
import dagger.hilt.android.AndroidEntryPoint
import mu.carfection.pos.core.data.OpenJobBus
import mu.carfection.pos.core.data.SessionRepository
import mu.carfection.pos.core.hardware.CaptureBus
import mu.carfection.pos.core.notify.EXTRA_JOB_ID
import mu.carfection.pos.core.notify.JobWatcher
import mu.carfection.pos.core.sync.OnlineSignal
import mu.carfection.pos.ui.LocalPhotoCapture
import mu.carfection.pos.ui.PosApp
import mu.carfection.pos.ui.theme.CarfectionistPosTheme
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    // Routes the camera result to whichever feature began the capture (jobs / intake).
    @Inject lateinit var captureBus: CaptureBus

    // Listens for jobs going ready and keeps the schedule alarms armed.
    @Inject lateinit var jobWatcher: JobWatcher

    // A tapped notification opens that job on the board — the same latched bus the quote
    // builder's "View job" uses, so there is one way in, not two.
    @Inject lateinit var openJobBus: OpenJobBus

    // Re-checks an offline admission each time the screen comes back (see onStart).
    @Inject lateinit var session: SessionRepository

    // Re-reads the network each time the screen comes back (see onStart).
    @Inject lateinit var connectivity: OnlineSignal

    // Registered on the Activity so the result survives a Compose teardown while the external
    // camera is foregrounded (which happens on a memory-tight tablet). Must be created before
    // the activity is STARTED, hence a property initializer.
    private val photoCapture =
        registerForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
            captureBus.complete(ok)
        }

    // Asked once. A refusal is survivable: alarms still fire, they just cannot speak — so
    // nothing downstream depends on the answer.
    private val askNotifications =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    // Gives the screens at least Brand.MIN_CANVAS_DP of width on a dense tablet by lowering the
    // density (so everything — boxes and text — shrinks together, keeping the design's
    // proportions). Configuration and LocalDensity both follow, so the compact breakpoints in
    // PosShell/CounterScreen see the same canvas the layouts get.
    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(canvasContext(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        jobWatcher.start()
        routeToJob(intent)

        setContent {
            CarfectionistPosTheme {
                CompositionLocalProvider(LocalPhotoCapture provides photoCapture) {
                    PosApp()
                }
            }
        }
    }

    /**
     * The screen came back on. A tablet let in by the offline PIN that has since lost its
     * sign-in would otherwise go on reading empty lists — send it to the PIN pad now.
     * The network is re-read first: a tablet that slept may have missed the "back online"
     * signal, and the sign-in check below decides by whether we are online.
     */
    override fun onStart() {
        super.onStart()
        connectivity.recheck()
        session.onAppForeground()
    }

    /** The activity is singleTop in practice — a tap while we are already open lands here. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        routeToJob(intent)
    }

    private fun routeToJob(intent: Intent?) {
        intent?.getStringExtra(EXTRA_JOB_ID)?.let { openJobBus.request(it) }
    }
}

/**
 * [base] with its density lowered so the long edge of the screen is at least
 * [mu.carfection.pos.ui.theme.Brand.MIN_CANVAS_DP] dp. Unchanged when the brand opts out (0) or
 * the screen is already that wide. The system font size is also capped at 1.15× here, because
 * the theme already raises every sp by PosFontScale and the two multiply.
 */
internal fun canvasContext(base: Context): Context {
    val minDp = mu.carfection.pos.ui.theme.Brand.MIN_CANVAS_DP
    if (minDp <= 0) return base
    val metrics = base.resources.displayMetrics
    val config = base.resources.configuration
    val longPx = maxOf(metrics.widthPixels, metrics.heightPixels)
    val dpi = config.densityDpi
    val fitDpi = longPx * 160 / minDp
    val maxFont = 1.15f
    if (dpi <= fitDpi && config.fontScale <= maxFont) return base
    val override = Configuration(config).apply {
        if (dpi > fitDpi) {
            // The dp sizes do not follow densityDpi on their own: rescale them too, or the
            // compact breakpoints keep seeing the old, narrower canvas.
            fun rescale(dp: Int) = if (dp == Configuration.SCREEN_WIDTH_DP_UNDEFINED) dp else dp * dpi / fitDpi
            screenWidthDp = rescale(screenWidthDp)
            screenHeightDp = rescale(screenHeightDp)
            smallestScreenWidthDp = rescale(smallestScreenWidthDp)
            densityDpi = fitDpi
        }
        fontScale = minOf(fontScale, maxFont)
    }
    return base.createConfigurationContext(override)
}

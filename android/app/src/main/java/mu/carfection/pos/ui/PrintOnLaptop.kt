package mu.carfection.pos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import mu.carfection.pos.core.network.PrintJobApi
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.Danger
import mu.carfection.pos.ui.theme.Hairline
import mu.carfection.pos.ui.theme.Success
import mu.carfection.pos.ui.theme.TextMuted
import mu.carfection.pos.ui.theme.TextSecondary
import mu.carfection.pos.ui.theme.Warning
import java.util.UUID
import javax.inject.Inject

/** Where one "Print on laptop" tap has got to. */
sealed interface LaptopPrint {
    data object Idle : LaptopPrint
    data object Sending : LaptopPrint
    /** Queued; [offline] = the laptop hasn't checked in lately, it prints when it is back. */
    data class Waiting(val offline: Boolean, val count: Int) : LaptopPrint
    data class Printed(val count: Int) : LaptopPrint
    data class Failed(val message: String) : LaptopPrint
}

@HiltViewModel
class LaptopPrintViewModel @Inject constructor(private val api: PrintJobApi) : ViewModel() {
    private val _state = MutableStateFlow<LaptopPrint>(LaptopPrint.Idle)
    val state: StateFlow<LaptopPrint> = _state
    private var watch: Job? = null
    private var docId: String? = null

    /** A new document on screen starts clean — a "Printed" from the last bill must not show here. */
    fun bind(documentId: String?) {
        if (documentId == docId) return
        docId = documentId
        watch?.cancel()
        _state.value = LaptopPrint.Idle
    }

    fun print(documentId: String, group: Boolean) {
        if (_state.value == LaptopPrint.Sending) return
        _state.value = LaptopPrint.Sending
        watch?.cancel()
        watch = viewModelScope.launch {
            // One key per tap: a retried request is the same job, never a second printout.
            val r = api.queue(documentId, UUID.randomUUID().toString(), group)
            if (r.error != null) { _state.value = LaptopPrint.Failed(r.error); return@launch }
            val n = r.jobIds.size
            _state.value = LaptopPrint.Waiting(offline = !r.stationOnline, count = n)
            // Follow the jobs for up to 3 minutes; the laptop normally answers within seconds.
            repeat(90) {
                delay(2_000)
                val rows = runCatching { api.status(r.jobIds) }.getOrNull() ?: return@repeat
                rows.firstOrNull { it.status == "failed" }?.let {
                    _state.value = LaptopPrint.Failed(it.error ?: "The laptop couldn't print it.")
                    return@launch
                }
                if (rows.size == n && rows.all { it.status == "printed" }) {
                    _state.value = LaptopPrint.Printed(n)
                    return@launch
                }
            }
        }
    }
}

/**
 * "Print on laptop": sends the issued document (with [group], every company's bill of a split
 * visit) to the shop's A4 printer on the laptop, and says how it went underneath.
 */
@Composable
fun PrintOnLaptopButton(
    documentId: String?,
    group: Boolean,
    modifier: Modifier = Modifier,
    fillWidth: Boolean = false,
    /** false = the screen shows [PrintOnLaptopStatus] itself, e.g. full width under a row of keys. */
    showStatus: Boolean = true,
    /** Draw the key in the screen's own style (label, enabled, onClick); null = the outlined default. */
    key: (@Composable (label: String, enabled: Boolean, onClick: () -> Unit) -> Unit)? = null,
) {
    val vm: LaptopPrintViewModel = hiltViewModel(key = "laptop-print")
    vm.bind(documentId)
    val s by vm.state.collectAsState()
    val enabled = documentId != null && s != LaptopPrint.Sending
    val label = if (s == LaptopPrint.Sending) "Sending…" else "Print on laptop"
    val onClick = { documentId?.let { vm.print(it, group) }; Unit }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        if (key != null) key(label, enabled, onClick)
        else Box(
            (if (fillWidth) Modifier.fillMaxWidth() else Modifier).height(48.dp).border(1.dp, Hairline, RoundedCornerShape(12.dp))
                .clickable(enabled = enabled, onClick = onClick)
                .padding(horizontal = 18.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                label,
                fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.5.sp,
                color = if (enabled) TextSecondary else TextMuted,
                maxLines = 1,
            )
        }
        if (showStatus) StatusLine(s)
    }
}

/** How the last "Print on laptop" went — the same state as the key on this screen. */
@Composable
fun PrintOnLaptopStatus(modifier: Modifier = Modifier) {
    val vm: LaptopPrintViewModel = hiltViewModel(key = "laptop-print")
    val s by vm.state.collectAsState()
    Box(modifier) { StatusLine(s) }
}

@Composable
private fun StatusLine(s: LaptopPrint) {
    val (text, color) = when (val x = s) {
        LaptopPrint.Idle, LaptopPrint.Sending -> null to TextMuted
        is LaptopPrint.Waiting ->
            (if (x.offline) "Queued — the laptop is off or asleep; it prints when it is back"
            else if (x.count > 1) "Sent ${x.count} invoices to the laptop…" else "Sent to the laptop…") to Warning
        is LaptopPrint.Printed -> (if (x.count > 1) "Printed all ${x.count} on the laptop" else "Printed on the laptop") to Success
        is LaptopPrint.Failed -> x.message to Danger
    }
    text?.let { Text(it, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = color) }
}

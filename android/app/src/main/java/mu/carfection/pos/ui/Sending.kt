package mu.carfection.pos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.Danger
import mu.carfection.pos.ui.theme.Success
import mu.carfection.pos.ui.theme.TextSecondary

/*
 * What a send shows while it runs and when it ends. Emailing a document makes the server build
 * its PDF first (~10 s), and a bare "…" on the button for that long read as a frozen tablet
 * (2026-12-02). So: a spinner on the button that was tapped at once, a line saying what is
 * happening, then a clear green or red outcome.
 */

/** A small spinning circle in [color]. */
@Composable
fun Spinner(color: Color, size: Dp = 18.dp) =
    CircularProgressIndicator(Modifier.size(size), color = color, strokeWidth = 2.2.dp, trackColor = Color.Transparent)

/** A button's content while its action runs: the spinner, then [label] when there is room. */
@Composable
fun BusyLabel(label: String?, color: Color, fontSize: TextUnit = 15.sp) =
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Spinner(color)
        if (label != null) Text(label, color = color, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = fontSize, maxLines = 1)
    }

/** The line under the send buttons while a send runs: what is happening, and that it takes a moment. */
@Composable
fun SendingLine(text: String, modifier: Modifier = Modifier) =
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        Spinner(TextSecondary, 16.dp)
        Text(text, color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp)
    }

/** How a send ended: a green tick or a red mark on a tinted strip. A trailing "✓" in [text] is dropped. */
@Composable
fun SentLine(text: String, ok: Boolean, modifier: Modifier = Modifier) {
    val c = if (ok) Success else Danger
    Row(
        modifier.fillMaxWidth().background(c.copy(alpha = 0.10f), RoundedCornerShape(10.dp)).padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Icon(if (ok) Icons.Outlined.CheckCircle else Icons.Outlined.ErrorOutline, contentDescription = null, tint = c, modifier = Modifier.size(19.dp))
        Text(text.removeSuffix(" ✓").removeSuffix("✓"), color = c, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
    }
}

/** The three states side by side, for checking on a device: am start … PreviewActivity --es composable mu.carfection.pos.ui.SendingKt.SendingPreview */
@androidx.compose.ui.tooling.preview.Preview(widthDp = 470)
@Composable
internal fun SendingPreview() = mu.carfection.pos.ui.theme.CarfectionistPosTheme {
    androidx.compose.foundation.layout.Column(
        Modifier.background(mu.carfection.pos.ui.theme.CardBg).padding(26.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            androidx.compose.foundation.layout.Box(
                Modifier.size(96.dp, 48.dp).background(mu.carfection.pos.ui.theme.Accent, RoundedCornerShape(13.dp)),
                contentAlignment = Alignment.Center,
            ) { Spinner(mu.carfection.pos.ui.theme.AccentInk) }
            androidx.compose.foundation.layout.Box(
                Modifier.size(220.dp, 48.dp).background(mu.carfection.pos.ui.theme.InsetAlt, RoundedCornerShape(13.dp)),
                contentAlignment = Alignment.Center,
            ) { BusyLabel("Sending…", mu.carfection.pos.ui.theme.TextMuted, 16.sp) }
        }
        SendingLine("Sending 2 quotations by email — the PDF takes a few seconds…")
        SentLine("2 quotes sent by email ✓", ok = true)
        SentLine("Email didn’t go: That email address doesn’t look right.", ok = false)
    }
}

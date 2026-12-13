package mu.carfection.pos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mu.carfection.pos.ui.theme.Accent
import mu.carfection.pos.ui.theme.AccentLine
import mu.carfection.pos.ui.theme.AccentSoft
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.Hairline
import mu.carfection.pos.ui.theme.Inset
import mu.carfection.pos.ui.theme.TextSecondary

/**
 * "Excludes VAT / Includes VAT" under a hand-typed price: says which side of VAT the number the
 * cashier typed is on. Shown only for a company that charges VAT (the caller hides it otherwise).
 * An inclusive line is stored as typed and the ledger extracts the VAT, so Rs 1,150 → Rs 1,000 +
 * Rs 150 VAT. Mirrors the web till's choice (features/counter, "Price includes VAT").
 */
@Composable
fun PriceIncludesVatChoice(inclusive: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        listOf(false to "Excludes VAT", true to "Includes VAT").forEach { (value, label) ->
            val on = inclusive == value
            Box(
                Modifier.weight(1f).height(44.dp)
                    .background(if (on) AccentSoft else Inset, RoundedCornerShape(12.dp))
                    .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(12.dp))
                    .clickable(role = Role.RadioButton) { onChange(value) },
                contentAlignment = Alignment.Center,
            ) {
                Text(label, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (on) Accent else TextSecondary)
            }
        }
    }
}

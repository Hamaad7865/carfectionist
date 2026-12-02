HAZ Print Station — print from the tablet on this laptop's printer
====================================================================

What it does
  When staff tap "Print on laptop" on the tablet (or in the back office), the
  invoice prints here on the A4 printer, without anyone touching the laptop.
  Works for Carfectionist and the tyre centre.

Before you start
  1. The printer is installed on this laptop and prints a Windows test page.
  2. In the back office (signed in as the owner): Settings -> Printing ->
     "Add a laptop". Copy the key it shows (it starts with ps_). It is shown once.

Install (on the laptop with the printer)
  1. Copy this whole folder anywhere on the laptop (Desktop is fine).
  2. Double-click Install.cmd.
     If Windows says "Windows protected your PC", click More info -> Run anyway.
  3. Press Enter for the web address, paste the key, pick the printer.
  4. Answer Y to "Stop this laptop from going to sleep while plugged in",
     and Y to "Keep printing with the lid CLOSED".
  Done. Settings -> Printing now shows the laptop as ONLINE.
  You can delete the copied folder afterwards; the program lives in
  %LOCALAPPDATA%\HazPrintStation.

When it works
  - Laptop on, signed in, screen locked:      prints.
  - Laptop asleep / lid closed on battery:     waits, prints when it wakes.
  - Laptop restarted but nobody signed in:     waits until someone signs in.
    (To print even then: Task Scheduler -> "HAZ Print Station" -> Properties ->
     "Run whether user is logged on or not", then type the Windows password.)

Change the printer or the key
  Run Install.cmd again.

Something wrong?
  Log: %LOCALAPPDATA%\HazPrintStation\print-station.log
  The tablet shows the reason under the button when a print fails.

Remove
  Double-click Uninstall.cmd, then Settings -> Printing -> Switch off.

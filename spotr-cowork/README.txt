SPOTR CoWork (Chrome extension)
===============================
One-click spot posting and quoting from your Outlook email to DAT One and Truckstop.
It starts with no customers. It already knows how freight emails are written (load lists,
tables with Load IDs and stop ZIPs, load lists pasted as pictures, multi-stop deliveries,
"Deliver to" address blocks, sizes -> linear feet, tarps = open deck, under 12,000 lbs and
40' = Hotshot, covered replies, carrier inquiries to skip) and learns YOUR customers as you go.

INSTALL (2 minutes)
1. Unzip SPOTR-CoWork.zip into a permanent folder, e.g. Documents\SPOTR CoWork (not Downloads).
   Don't move or rename that folder later.
2. Chrome -> chrome://extensions -> turn on "Developer mode" (top right).
3. "Load unpacked" -> pick the "SPOTR CoWork" folder. Pin it (puzzle icon -> pin "SPOTR CoWork").
4. The Settings page opens: fill in Your name, Your email, Your phone and click Save.
   (Posts go out under YOUR DAT and Truckstop sign-ins; quote replies are from you.)
5. Sign in to DAT One (one.dat.com) and Truckstop (main.truckstop.com) in Chrome once.
It starts empty: no customers, no margins, no names. It learns your accounts as you post and quote.

DAILY USE
- Open a customer email in Outlook on the web. The SPOTR bar shows each load it found.
- Spot Post = posts to DAT + Truckstop (dry vans and straight box trucks: DAT only).
- Quote = market rates (DAT + Truckstop) + your margin; "Reply with quote" opens a Reply all.
- A customer covered a load? SPOTR takes it down when their "covered" email comes in.

HOW IT LEARNS YOUR CUSTOMERS (no setup needed)
- First post from a new sender: its trailer, commodity, hours and accessorials are remembered.
- Anything you change before posting (Shift+click Spot Post) becomes a rule for that customer.
- Usual pickup: if an email only gives delivery addresses, the bar asks once
  "Where is your usual pickup?" and remembers it. After 3 posts from the same town it learns it too.
- List senders: a customer who emails 3+ open loads at once is treated as sending full lists:
  each newer list replaces the last and loads missing from it come down off the boards.
- Load lists pasted as pictures are read automatically.
- Settings -> Customers shows everything it learned; you can change any of it
  (Full lists, Usual pickup, Pictures, DAT email only, trailer, commodity, margins, Ignore).

UPDATES (one click, from GitHub)
- When there's a new version, the SPOTR CoWork icon shows a small orange "UP".
  Click the icon -> Check for updates. The updater page opens:
  - First time only: click "Choose my SPOTR CoWork folder" and pick the folder you loaded in Chrome
    (e.g. Documents\SPOTR CoWork). When Chrome asks, choose "Allow on every visit" / "Edit files".
  - Click "Update now". It downloads the new files into that folder and restarts SPOTR CoWork.
  Your customers and settings are kept.
- Always load it from the same folder (a different folder = Chrome starts SPOTR CoWork fresh).

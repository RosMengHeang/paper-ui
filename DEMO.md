# Demo video: shot list (30-60 s)

Goal: one real physical loop on the real thing. Print an arithmetic sheet, intentionally answer `7 × 8 = 54` in dark ink, scan the printed QR code with a phone, review/confirm `54` on the desk, and hold Sheet 1 and Sheet 2 together so viewers see the verified correction (`56`), explanation, and targeted follow-up.

**Prep**
- Before shooting, wait ~60 s after any live test run so the per-minute model budget is fresh.
- Run the desk on the laptop (`http://localhost:3240`) and expose a reachable HTTPS origin (for example a tunnel URL) in **Phone scan handoff → Set HTTPS origin** before printing Sheet 1 so the printed QR opens directly on the phone.
- Load A4 or Letter paper matching the header toggle. Use a dark pen (black or blue felt-tip reads best).
- Start with **Adaptive arithmetic worksheet** (default starter chip; Sheet 1 always begins with `7 × 8 =`). General-purpose requests ("Design my dream house", "A quiz on Khmer history") still work too.
- For zero-quota local rehearsal in Chrome without a printer or phone, open `http://localhost:3240/?mock=1` in one browser window and open the printed/copied QR link in a second browser profile/window (clearly labeled as Fixture Mode, never presented as live).

| # | Time | Shot | On screen / action | VO / caption |
|---|---|---|---|---|
| 1 | 0-5 s | Close-up of the desk UI | Click **Adaptive arithmetic worksheet**; Sheet 1 streams out of the printer slot with `7 × 8 =` and a single-page QR code | "I burned the chat. This AI only talks on paper." |
| 2 | 5-12 s | Real printer, handheld | Press **Print sheet 1**; the physical A4/Letter page comes out of the printer | "Print the worksheet." |
| 3 | 12-22 s | Overhead of the desk | Write answers in the boxes with a dark pen, intentionally writing **54** for `7 × 8` | "Answer with a pen. Even get one wrong." |
| 4 | 22-30 s | Phone in hand | Scan the QR printed on the sheet (opens `/capture/<token>`), snap the full sheet with all 4 corner squares in frame | "Scan the sheet's QR. Your phone sends only the read marks back to the desk." |
| 5 | 30-38 s | Laptop desk review | Desk stops waiting and shows **Received from phone · Check what I read**, displaying **54** (editable if misread) and **3/4 correct** | Caption: *code-verified math + human review before next print* |
| 6 | 38-48 s | Laptop + real printer | Click **Looks right. Print next**; Sheet 2 prints with **Score: 3/4**, **7 × 8 = 56 (you wrote 54)**, a step-by-step explanation, and targeted multiplication follow-ups | "And the next sheet corrects 54 to 56 and drills what you missed." |
| 7 | 48-56 s | Overhead comparison | Hold Sheet 1 (`54` in ink) and Sheet 2 (`56` + follow-up) side by side | Caption: *Paper UI · OpenUI Burn the Chat · Wildcard* |

**Tips & fallbacks**
- If a QR link expires before you scan, click **Fresh QR (no reprint)** on the desk and scan the on-screen QR for the same printed sheet.
- Keep the phone parallel to the page in good light. A wrong-page or unreadable photo is rejected without consuming the QR token.
- If cross-device networking isn't available during a shoot, use **Upload photo** on the desk or flip **No printer?** to fill on screen.
- For a 15-second cut, use shots 3, 4, 5, 6, 7.

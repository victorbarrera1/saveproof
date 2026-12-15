# 20-second demo script

Command: `npm run demo` (about 6 seconds with the jsdom driver on a laptop-class machine).

| Time | Screen | Voice-over / caption |
| --- | --- | --- |
| 0-3 s | Terminal, `npm run demo` typed | "This form says Saved. Is it?" |
| 3-8 s | Case 1 output: `FAIL`, "The app said "Saved", but the new value was gone after reloading" | "HTTP 200, toast shown, value lost after a reload." |
| 8-14 s | Case 2 output: reload `PASS`, fresh-session `FAIL`, "only lives on this device" | "Here it even survives the reload. A clean browser, same account: old value." |
| 14-18 s | Case 3 output: `PASS` with `POST /api/profile -> 200` | "Same form, real write: pass." |
| 18-20 s | `Demo OK` line | "SaveProof. Proof, not toasts." |

To record: `asciinema rec -c "npm run demo"` or any screen recorder; keep the terminal
at 100 columns so the check lines do not wrap.

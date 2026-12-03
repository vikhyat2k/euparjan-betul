# E-Uparjan Slot Booking Scraper

A Playwright-based desktop automation tool to extract slot booking data for the **Betul district** from the MP E-Uparjan portal.

## 🛠️ Quick Start

1.  **Install Node.js**: Download and install from [nodejs.org](https://nodejs.org/).
2.  **Run the Scraper**:
    *   **Double-click `run.bat`**.
    *   This will automatically install dependencies (`npm install`) and the Chromium browser.
3.  **Manual Login**:
    *   A Chrome window will open. **Log in manually** to the portal.
    *   Navigate to the dashboard (Rabi 2026-27 -> District Manager -> Betul).
4.  **Start Automating**:
    *   Once logged in, **return to the command window and press [Enter]**.
    *   The scraper will now automatically visit all 64 centers and extract data.

## 📁 Output

The results will be saved in the `output\` folder:
*   **`slot_raw.json`**: Used for importing into the **Slot Reports** dashboard.
*   **`slot_report.xlsx`**: A multi-sheet Excel report (Date-wise, Valid Slots, Centre Summary).

## ⚠️ Notes
*   **Don't close the browser window** while the scraper is running.
*   If the portal is slow, the scraper will automatically retry failed centers.
*   Working days are calculated automatically (Mon-Fri) for slot validity.

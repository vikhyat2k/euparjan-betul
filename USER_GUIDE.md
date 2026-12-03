# E-Uparjan Reporting Suite — User Guide

This package consists of two powerful tools designed to automate and professionalize E-Uparjan reporting for the Betul district.

1.  **Slot Booking Scraper**: A desktop tool to extract hidden slot data directly from the portal.
2.  **E-Uparjan Interactive Dashboard**: A web-based suite for analyzing data and generating premium A4 reports via the **Print Studio** and **Slot Reports** modules.

---

## 🚀 Part 1: Slot Booking Scraper
**Goal**: Get raw data that is otherwise difficult to extract from the portal.

### 📋 Prerequisites
*   **Node.js**: Must be installed on the computer ([Download here](https://nodejs.org/)).
*   **Stable Internet**: Required for the connection to the portal.

### 🛠️ Execution Steps
1.  Open the `scraper\` folder.
2.  **Double-click `run.bat`**.
3.  A command window will open and automatically install any missing components (Playwright Chrome).
4.  **Action Required**: A Chrome browser window will open. You must **log in manually** into the E-Uparjan portal (Kharif 2026-27 -> District Manager -> Betul).
5.  Once you reach the dashboard, **return to the command window and press [Enter]**.
6.  The scraper will now take over, crawling all 18 procurement centers. This usually takes 2-5 minutes.

### 📁 Outputs (Found in `scraper\output\`)
*   **`slot_raw.json`**: Use this to feed the web dashboard (Part 2).
*   **`slot_report.xlsx`**: A formatted Excel report with three sheets (All Slots, Valid Slots <=7d, and Centre Summary).

---

## 📊 Part 2: Using the Web Dashboard
**Goal**: Analyze slot validity and generate professional A4 PDFs.

### 🔍 Slot Booking Reports Module
1.  Open the web application and select **"Slot Booking Reports"** 📅 from the sidebar.
2.  **Import Data**: Click the **"Import Scraper Output"** box and select the `slot_raw.json` file you generated in Part 1.
3.  **Analyze Validity**:
    *   The system automatically calculates the **7-working-day window** (Mon-Fri).
    *   **Valid (≤7d)**: Slots booked recently.
    *   **Expired (>7d)**: Slots older than 7 working days (likely to cause issues if not monitored).
4.  **Compare with Procurement**:
    *   Go to the **"Comparison"** tab.
    *   Click "Load Procurement Data" (Note: You must have uploaded the "Procurement to Date" report in the Data Manager first).
    *   The system will highlight centers where Booked Quantity significantly exceeds Actual Procurement (Gap %).

---

## ✉️ Part 3: Messenger (WhatsApp Alerts)
**Goal**: Instantly notify transporters and centers about pendency or AC Note acceptance.

### 📝 Usage Steps
1.  Navigate to **"Messenger"** ✉️ in the sidebar.
2.  **Select Mode**: Use the top toggle to switch between **Transport Messenger** (to push movement) and **AC Note Messenger** (for acceptance status).
3.  **Upload Reports**:
    *   For Transport: Upload procurement reports (Society/Mandi).
    *   For AC Note: Upload the 'AC Note' report from the portal.
4.  **Automatic Numbering**: The system performs sequential numbering (**# column**) of all centers. This helps in identifying top priority centers (e.g., center #1 has the highest pendency).
5.  **Send Alert**:
    *   Click on a row to preview the pre-formatted WhatsApp message in Hindi.
    *   Click **"Send via WhatsApp"** to open the message directly in your WhatsApp client.
    *   Use the **"District Summary"** button to copy a full list for group reporting.

---

## 🖨️ Part 4: Print Studio (Premium A4 Reports)
**Goal**: Format *any* report (Excel or CSV) into a perfectly scaled, professional A4 document.

### 📝 Step-by-Step Instructions
1.  Navigate to **"Print Studio"** 🖨️ in the sidebar.
2.  **Load Data**:
    *   **Option A**: Click **"Upload Excel"** and select any E-Uparjan report.
    *   **Option B**: Pick an existing report from the "Dashboard" source (if already uploaded in the Data Manager).
3.  **Manage Columns**:
    *   Click **"Manage Columns"** to open the panel.
    *   Pick exactly which columns to show. The table updates in real-time.
    *   The system automatically cleans center names and extracts 8-digit center codes.
4.  **Scaling & Width Mastery**:
    *   **Table Width**: Use the slider to increase width (e.g., 2000px) for reports with many columns. This prevents text from wrapping too much.
    *   **Print Auto-Scaling**: The engine automatically detects your column count and scales the font size to fit your data into a professional A4 Landscape layout.
5.  **Export & Share**:
    *   **Print Report**: Opens the browser print dialog. Ensure headers repeat on every page!
    *   **Email**: Simulate sending the report to a stakeholder with a professional flow.

---

## 💡 Troubleshooting & Tips
*   **Total at Bottom**: In Print Studio, the "Total" (योग) row is automatically pinned to the bottom, regardless of sorting.
*   **S.No. Check**: The serial numbers (1, 2, 3...) are automatically generated and start from 1.
*   **Empty Centers**: If the scraper shows "0 slots" for a center, it will automatically retry. If it persists, the portal is likely returning a blank page for that specific center.
*   **Scaling Limit**: If you have 20+ columns, use **Landscape** orientation and set **Target Pages** to at least "2" for maximum readability.

---
> [!IMPORTANT]
> This package is optimized for the **Betul District - KMS 2026-27** season. All manual inputs and center codes are pre-configured.

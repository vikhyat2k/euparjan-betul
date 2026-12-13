// Report schemas — 13 upload types (a–m)
// expectedColumns: hints shown to user in column mapper UI
// These are NOT enforced — user maps manually via dropdown

export const REPORT_TYPES = {
  PROCUREMENT_TO_DATE: 'procurement_to_date',
  DAILY_PROCUREMENT_YOY: 'daily_procurement_yoy',
  CENTER_TYPE_STATUS: 'center_type_status',
  SOCIETY_DETAILS: 'Society_Wise_Procurement_and_Payment_Details',
  MANDI_DETAILS: 'Mandi_Wise_Procurement_and_Payment_Details',
  ACCEPTANCE_DETAILS: 'Acceptance_Note_Details',
  JIT_PAYMENT: 'jit_payment_data',
  SLOT_REPORT: 'slot_report',
  SLOT_PND: 'slot_pnd',        // Purchase Not Done Excel
  SLOT_WHEAT: 'slot_wheat',    // Wheat Purchase Excel
  BEG_ANALYSIS: 'beg_analysis', // Bag Analysis Scraper JSON
  SOCIETY_TRANSPORT: 'society_transport_db', // Society-level challan & transporter DB
  CENTER_CATEGORY_REGISTRY: 'center_category_history', // Dynamic center category conversion log
  TRANSPORT_SCRAPE_STATE: 'transport_scrape_state', // Incremental transport scraper state & completeness
  TRANSPORT_SYNC_CONFIG: 'transport_sync_config', // Incremental transport scraper schedule & sync config
};

export const REPORT_SCHEMAS = [
  {
    id: REPORT_TYPES.PROCUREMENT_TO_DATE,
    cardLabel: 'a',
    nameHindi: 'आज तक खरीदी',
    nameEnglish: 'Procurement to Date',
    descriptionEnglish: 'Cumulative procurement figures per society from season start to today.',
    module: [1],
    expectedColumns: [
      { field: 'society_name', labelHindi: 'उपार्जन केंद्र', labelEnglish: 'Center Name' },
      { field: 'total_farmers', labelHindi: 'कुल किसानो की संख्या', labelEnglish: 'Total Farmers' },
      { field: 'yesterday_quantity_qtl', labelHindi: 'कल तक कुल खरीदी मात्रा', labelEnglish: "Yesterday's Qty (Qtl)" },
      { field: 'today_quantity_qtl', labelHindi: 'आज की खरीदी मात्रा', labelEnglish: "Today's Qty (Qtl)" },
      { field: 'total_quantity_qtl', labelHindi: 'कुल खरीदी की मात्रा', labelEnglish: 'Total Qty (Qtl)' },
    ],
  },
  {
    id: REPORT_TYPES.DAILY_PROCUREMENT_YOY,
    cardLabel: 'b',
    nameHindi: 'दिनांकवार खरीदी (दो वर्ष)',
    nameEnglish: 'Daily Procurement Year-on-Year',
    descriptionEnglish: 'Day-by-day procurement for current year vs last year for trend comparison.',
    module: [1],
    expectedColumns: [
      { field: 'date', labelHindi: 'दिनांक', labelEnglish: 'Date' },
      { field: 'current_year_qtl', labelHindi: 'वर्तमान वर्ष (क्विंटल)', labelEnglish: 'Current Year (Qtl)' },
      { field: 'last_year_qtl', labelHindi: 'विगत वर्ष (क्विंटल)', labelEnglish: 'Last Year (Qtl)' },
    ],
  },
  {
    id: REPORT_TYPES.CENTER_TYPE_STATUS,
    cardLabel: 'e',
    nameHindi: 'उपार्जन स्थल प्रकार स्थिति',
    nameEnglish: 'Procurement Status by Center Type',
    descriptionEnglish: 'Procurement breakdown by center type (PACS, Vyapam, others).',
    module: [1],
    expectedColumns: [
      { field: 'center_type', labelHindi: 'केंद्र प्रकार', labelEnglish: 'Center Type' },
      { field: 'center_count', labelHindi: 'केंद्र संख्या', labelEnglish: 'Center Count' },
      { field: 'total_quantity_qtl', labelHindi: 'कुल मात्रा (क्विंटल)', labelEnglish: 'Total Qty (Qtl)' },
      { field: 'total_farmers', labelHindi: 'कुल किसान', labelEnglish: 'Total Farmers' },
    ],
  },
  {
    id: REPORT_TYPES.SOCIETY_DETAILS,
    cardLabel: 'm1',
    nameHindi: 'समिति स्तरीय खरीदी विवरण',
    nameEnglish: 'Society Level Details',
    descriptionEnglish: 'Transport and handling status for society level centers.',
    module: [1, 3],
    expectedColumns: [
      { field: 'procured', labelHindi: 'कुल खरीदी (Qtl)', labelEnglish: 'Purchased Quantity' },
      { field: 'ready', labelHindi: 'परिवहन हेतु तैयार (Qtl)', labelEnglish: 'Ready to Transport' },
      { field: 'transported', labelHindi: 'कुल परिवहन (Qtl)', labelEnglish: 'Total Transported' },
    ],
  },
  {
    id: REPORT_TYPES.MANDI_DETAILS,
    cardLabel: 'm2',
    nameHindi: 'मंडी स्तरीय खरीदी विवरण',
    nameEnglish: 'Mandi Level Details',
    descriptionEnglish: 'Transport and handling status for mandi level centers.',
    module: [1, 3],
    expectedColumns: [
      { field: 'procured', labelHindi: 'कुल खरीदी (Qtl)', labelEnglish: 'Purchased Quantity' },
      { field: 'ready', labelHindi: 'परिवहन हेतु तैयार (Qtl)', labelEnglish: 'Ready to Transport' },
      { field: 'transported', labelHindi: 'कुल परिवहन (Qtl)', labelEnglish: 'Total Transported' },
    ],
  },
  {
    id: REPORT_TYPES.ACCEPTANCE_DETAILS,
    cardLabel: 'm3',
    nameHindi: 'स्वीकृति पत्रक (AC Note) विवरण',
    nameEnglish: 'Acceptance Note Details',
    descriptionEnglish: 'Godown acceptance and weightment status.',
    module: [1, 3],
    expectedColumns: [
      { field: 'procured', labelHindi: 'कुल खरीदी (Qtl)', labelEnglish: 'Purchased Quantity' },
      { field: 'accepted', labelHindi: 'कुल स्वीकृत मात्रा (Qtl)', labelEnglish: 'Accepted Quantity' },
    ],
  },
  {
    id: REPORT_TYPES.JIT_PAYMENT,
    cardLabel: 'jit',
    nameHindi: 'जे.आई.टी भुगतान डेटा',
    nameEnglish: 'JIT Payment Data',
    descriptionEnglish: 'Extracted payment metrics from JIT portal.',
    module: [6], // specifically for the Level Report mapping
  },
  {
    id: REPORT_TYPES.SLOT_REPORT,
    cardLabel: 's1',
    nameHindi: 'स्लॉट बुकिंग डेटा (JSON)',
    nameEnglish: 'Slot Booking Data (JSON)',
    descriptionEnglish: 'Raw slot booking JSON from scraper output (slot_raw.json).',
    module: [5],
    format: 'json',
  },
  {
    id: REPORT_TYPES.SLOT_PND,
    cardLabel: 's2',
    nameHindi: 'अविक्रीत सूची (PND)',
    nameEnglish: 'Purchase Not Done (PND)',
    descriptionEnglish: 'Excel report of farmers who booked slots but did not sell.',
    module: [5],
    format: 'excel',
  },
  {
    id: REPORT_TYPES.SLOT_WHEAT,
    cardLabel: 's3',
    nameHindi: 'धान खरीदी विवरण',
    nameEnglish: 'Paddy Purchase Details',
    descriptionEnglish: 'Actual purchase quantities from portal reports.',
    module: [5],
    format: 'excel',
  },
  {
    id: REPORT_TYPES.BEG_ANALYSIS,
    cardLabel: 'beg',
    nameHindi: 'बारदाना विश्लेषण (JSON)',
    nameEnglish: 'Bag Analysis (JSON)',
    descriptionEnglish: 'Bag quantities vs procurement mismatch data from scraper.',
    module: [1, 5],
    format: 'json',
  },
  {
    id: REPORT_TYPES.SOCIETY_TRANSPORT,
    cardLabel: 'tr',
    nameHindi: 'सोसायटी परिवहन व परिवहनकर्ता (JSON)',
    nameEnglish: 'Society Transport & Transporter DB',
    descriptionEnglish: 'Challan-level society dispatch, vehicle, transporter & AC status database.',
    module: [3],
    format: 'json',
  },
  {
    id: REPORT_TYPES.CENTER_CATEGORY_REGISTRY,
    internalOnly: true,
    cardLabel: 'reg',
    nameHindi: 'केंद्र श्रेणी इतिहास',
    nameEnglish: 'Center Category Registry',
    descriptionEnglish: 'Authoritative center-type conversion registry & audit trail.',
    module: [3],
    format: 'json',
  },
  {
    id: REPORT_TYPES.TRANSPORT_SCRAPE_STATE,
    internalOnly: true,
    cardLabel: 'tr-state',
    nameHindi: 'परिवहन स्क्रैप स्थिति (JSON)',
    nameEnglish: 'Transport Scrape State',
    descriptionEnglish: 'Incremental transport scraper checkpoints, date/society completeness & run history.',
    module: [3],
    format: 'json',
  },
  {
    id: REPORT_TYPES.TRANSPORT_SYNC_CONFIG,
    internalOnly: true,
    cardLabel: 'tr-cfg',
    nameHindi: 'परिवहन सिंक विन्यास (JSON)',
    nameEnglish: 'Transport Sync Config',
    descriptionEnglish: 'Schedule windows, re-verification policy & execution settings for transport scraper.',
    module: [3],
    format: 'json',
  },
];

export const getSchema = (reportTypeId) =>
  REPORT_SCHEMAS.find((s) => s.id === reportTypeId);

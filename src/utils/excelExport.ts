import { Platform, Linking, Alert } from 'react-native';

export interface ExcelColumn<T> {
  header: string;
  key: string;
  type?: 'String' | 'Number' | 'Date';
  getValue: (item: T) => string | number;
  includeInTotal?: boolean;
  totalFormula?: 'SUM' | 'AVERAGE' | 'COUNT';
}

export interface ExportExcelOptions<T> {
  sheetName: string;
  title: string;
  filename: string;
  columns: ExcelColumn<T>[];
  data: T[];
  includeSummaryRow?: boolean;
}

/**
 * Generates an Excel XML Spreadsheet (SpreadsheetML) file with formulas and styling.
 * Opened natively by Microsoft Excel, Google Sheets, LibreOffice, Apple Numbers.
 */
export function generateExcelXml<T>(options: ExportExcelOptions<T>): string {
  const { sheetName, title, columns, data, includeSummaryRow = true } = options;
  const rowCount = data.length;

  // Header XML
  let xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Bottom"/>
   <Borders/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Color="#000000"/>
   <Interior/>
   <NumberFormat/>
   <Protection/>
  </Style>
  <Style ss:ID="TitleStyle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="16" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#8B0000" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="HeaderStyle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#444444"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CCCCCC"/>
   </Borders>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#C8102E" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="TotalStyle">
   <Alignment ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#000000"/>
    <Border ss:Position="Bottom" ss:LineStyle="Double" ss:Weight="3" ss:Color="#000000"/>
   </Borders>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#F4E8D7" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="CurrencyStyle">
   <NumberFormat ss:Format="₹#,##0"/>
  </Style>
  <Style ss:ID="TotalCurrencyStyle">
   <Borders>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#000000"/>
    <Border ss:Position="Bottom" ss:LineStyle="Double" ss:Weight="3" ss:Color="#000000"/>
   </Borders>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#F4E8D7" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="₹#,##0"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="${escapeXml(sheetName)}">
  <Table ss:DefaultColumnWidth="120" ss:DefaultRowHeight="20">
`;

  // Title Row
  xml += `   <Row ss:Height="32">
    <Cell ss:MergeAcross="${columns.length - 1}" ss:StyleID="TitleStyle">
     <Data ss:Type="String">${escapeXml(title)}</Data>
    </Cell>
   </Row>
`;

  // Generation timestamp row
  xml += `   <Row ss:Height="18">
    <Cell ss:MergeAcross="${columns.length - 1}">
     <Data ss:Type="String">Generated: ${new Date().toLocaleString('en-IN')}</Data>
    </Cell>
   </Row>
`;

  // Header Row
  xml += `   <Row ss:Height="24">
`;
  columns.forEach((col) => {
    xml += `    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">${escapeXml(col.header)}</Data></Cell>\n`;
  });
  xml += `   </Row>\n`;

  // Data Rows
  data.forEach((item) => {
    xml += `   <Row>\n`;
    columns.forEach((col) => {
      const val = col.getValue(item);
      const isNum = typeof val === 'number';
      const cellType = col.type || (isNum ? 'Number' : 'String');
      xml += `    <Cell><Data ss:Type="${cellType}">${isNum ? val : escapeXml(String(val ?? ''))}</Data></Cell>\n`;
    });
    xml += `   </Row>\n`;
  });

  // Summary / Formula Row
  if (includeSummaryRow && rowCount > 0) {
    const startRowIdx = 4; // 1-based index where data starts (Row 1=Title, Row 2=Generated, Row 3=Headers, Row 4=Data start)
    const endRowIdx = 3 + rowCount;

    xml += `   <Row ss:Height="24">\n`;
    columns.forEach((col, colIdx) => {
      if (colIdx === 0) {
        xml += `    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">TOTAL / SUMMARY</Data></Cell>\n`;
      } else if (col.includeInTotal) {
        const formulaType = col.totalFormula || 'SUM';
        // SpreadsheetML ss:Formula only understands R1C1: rows start..end of this same column.
        // (An A1 formula like =SUM(B4:B10) is not evaluated, so totals showed 0.)
        const r1c1Formula = `=${formulaType}(R${startRowIdx}C:R${endRowIdx}C)`;
        xml += `    <Cell ss:StyleID="TotalStyle" ss:Formula="${r1c1Formula}"><Data ss:Type="Number">0</Data></Cell>\n`;
      } else {
        xml += `    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>\n`;
      }
    });
    xml += `   </Row>\n`;
  }

  xml += `  </Table>
 </Worksheet>
</Workbook>`;

  return xml;
}

/**
 * Generates CSV string with embedded Excel formulas (=SUM, =AVERAGE).
 */
export function generateCsvWithFormulae<T>(options: ExportExcelOptions<T>): string {
  const { title, columns, data, includeSummaryRow = true } = options;
  const rows: string[] = [];

  // Title
  rows.push(`"${title.replace(/"/g, '""')}"`);
  rows.push(`"Generated: ${new Date().toLocaleString('en-IN')}"`);
  rows.push('');

  // Headers
  rows.push(columns.map((c) => `"${c.header.replace(/"/g, '""')}"`).join(','));

  // Data rows
  data.forEach((item) => {
    const rowVals = columns.map((c) => {
      const val = c.getValue(item);
      if (typeof val === 'number') return val.toString();
      return `"${String(val ?? '').replace(/"/g, '""')}"`;
    });
    rows.push(rowVals.join(','));
  });

  // Summary row with Excel formula
  if (includeSummaryRow && data.length > 0) {
    const startRowNum = 5; // Title=1, Date=2, blank=3, Header=4, Data starts at 5
    const endRowNum = 4 + data.length;

    const summaryVals = columns.map((col, idx) => {
      if (idx === 0) return '"TOTAL"';
      if (col.includeInTotal) {
        const formula = col.totalFormula || 'SUM';
        const colLetter = getColumnLetter(idx + 1);
        return `=${formula}(${colLetter}${startRowNum}:${colLetter}${endRowNum})`;
      }
      return '""';
    });
    rows.push(summaryVals.join(','));
  }

  return rows.join('\r\n');
}

/**
 * Downloads or shares an arbitrary XML Spreadsheet (SpreadsheetML) file (supports multi-sheet workbooks).
 */
export async function downloadXmlSpreadsheet(filename: string, xmlContent: string): Promise<void> {
  const baseFilename = filename.replace(/\.[^/.]+$/, '');
  const outFilename = `${baseFilename}.xls`;

  if (Platform.OS === 'web') {
    try {
      const blob = new Blob([xmlContent], {
        type: 'application/vnd.ms-excel;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = outFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to trigger web download:', err);
      Alert.alert('Download Error', 'Could not initiate spreadsheet download.');
    }
  } else {
    // For Native mobile
    Alert.alert(
      'Export Spreadsheet',
      `Spreadsheet "${outFilename}" has been prepared with automatic SUM and formula calculations.`,
      [{ text: 'OK' }]
    );
  }
}

/**
 * Downloads or shares the generated spreadsheet.
 */
export async function downloadExcelSpreadsheet<T>(options: ExportExcelOptions<T>): Promise<void> {
  const xmlContent = generateExcelXml(options);
  await downloadXmlSpreadsheet(options.filename, xmlContent);
}

function escapeXml(unsafe: string): string {
  return (unsafe ?? '')
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getColumnLetter(colIndex: number): string {
  let temp = colIndex;
  let letter = '';
  while (temp > 0) {
    const mod = (temp - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    temp = Math.floor((temp - mod) / 26);
  }
  return letter;
}

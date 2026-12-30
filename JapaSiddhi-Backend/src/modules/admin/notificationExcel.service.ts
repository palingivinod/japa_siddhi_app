import ExcelJS from 'exceljs';

import mysql from '../../database/mysql';

const MAX_ROWS = 5000;

export type ExcelMatchUser = {
  id: number;
  name: string;
  userCode: string;
  mobile: string;
  email: string;
};

export type ExcelUnmatchedRow = {
  row: number;
  value: string;
  reason: string;
};

export type ExcelMatchResult = {
  matched: ExcelMatchUser[];
  unmatched: ExcelUnmatchedRow[];
  rowCount: number;
};

type SheetRow = {
  row: number;
  userId: string;
  userCode: string;
  phone: string;
};

type DirectoryUser = ExcelMatchUser;

const cellText = (value: ExcelJS.CellValue): string => {
  if (value == null) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(Math.trunc(value)) : '';
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return '';
  }
  if (typeof value === 'object') {
    const anyValue = value as any;
    if (anyValue.result != null) {
      return cellText(anyValue.result);
    }
    if (anyValue.text != null) {
      return String(anyValue.text).trim();
    }
    if (Array.isArray(anyValue.richText)) {
      return anyValue.richText
        .map((part: any) => String(part?.text || ''))
        .join('')
        .trim();
    }
  }
  return String(value).trim();
};

const headerKey = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9]/g, '');

const isIdHeader = (key: string) =>
  ['userid', 'id', 'uid', 'memberid', 'devoteeid'].includes(key);

const isCodeHeader = (key: string) =>
  ['usercode', 'code', 'membercode'].includes(key);

const isPhoneHeader = (key: string) =>
  [
    'phone',
    'phonenumber',
    'mobile',
    'mobilenumber',
    'contact',
    'contactnumber',
  ].includes(key);

const phoneDigits = (raw: string) => {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};

const parseUserId = (raw: string) => {
  const text = String(raw || '').trim();
  const code = text.match(/^bpjs0*(\d+)$/i);
  if (code) {
    return Number(code[1]) || 0;
  }
  if (/^\d+$/.test(text) && text.replace(/\D/g, '').length < 10) {
    return Number(text) || 0;
  }
  return 0;
};

const looksLikeHeader = (values: string[]) =>
  values.some(value => {
    const key = headerKey(value || '');
    return isIdHeader(key) || isCodeHeader(key) || isPhoneHeader(key);
  });

const rowsFromMatrix = (matrix: Array<{row: number; values: string[]}>) => {
  const rows: SheetRow[] = [];
  if (!matrix.length) {
    return rows;
  }

  let idCol = -1;
  let codeCol = -1;
  let phoneCol = -1;
  let start = 0;
  if (looksLikeHeader(matrix[0].values)) {
    matrix[0].values.forEach((value, index) => {
      const key = headerKey(value || '');
      if (idCol < 0 && isIdHeader(key)) {
        idCol = index;
      } else if (codeCol < 0 && isCodeHeader(key)) {
        codeCol = index;
      } else if (phoneCol < 0 && isPhoneHeader(key)) {
        phoneCol = index;
      }
    });
    start = 1;
  }

  for (let i = start; i < matrix.length; i += 1) {
    const item = matrix[i];
    const values = item.values.map(value => String(value || '').trim());
    if (!values.some(Boolean)) {
      continue;
    }

    if (idCol >= 0 || codeCol >= 0 || phoneCol >= 0) {
      const userId = idCol >= 0 ? values[idCol] || '' : '';
      const userCode = codeCol >= 0 ? values[codeCol] || '' : '';
      const phone = phoneCol >= 0 ? values[phoneCol] || '' : '';
      if (userId || userCode || phone) {
        rows.push({row: item.row, userId, userCode, phone});
      }
      continue;
    }

    const first = values.find(Boolean) || '';
    rows.push({
      row: item.row,
      userId: parseUserId(first) ? first : '',
      userCode: /^bpjs/i.test(first) ? first : '',
      phone: phoneDigits(first) ? first : '',
    });
  }

  return rows;
};

const readXlsxRows = async (buffer: Buffer) => {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as any);
  } catch {
    const error: any = new Error(
      'Could not read this Excel file. Save it as .xlsx and upload again.',
    );
    error.statusCode = 400;
    throw error;
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    const error: any = new Error('The Excel file has no sheet.');
    error.statusCode = 400;
    throw error;
  }

  const matrix: Array<{row: number; values: string[]}> = [];
  sheet.eachRow({includeEmpty: false}, (row, rowNumber) => {
    const values: string[] = [];
    row.eachCell({includeEmpty: true}, (cell, colNumber) => {
      values[colNumber - 1] = cellText(cell.value);
    });
    matrix.push({row: rowNumber, values});
  });
  return rowsFromMatrix(matrix);
};

const splitCsvLine = (line: string) => {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (ch === ',' && !quoted) {
      out.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  out.push(current.trim());
  return out;
};

const readCsvRows = (buffer: Buffer) => {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  const matrix: Array<{row: number; values: string[]}> = [];
  lines.forEach((line, index) => {
    if (!String(line || '').trim()) {
      return;
    }
    matrix.push({row: index + 1, values: splitCsvLine(line)});
  });
  return rowsFromMatrix(matrix);
};

const isZipXlsx = (buffer: Buffer) =>
  buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;

const LOOKUP_CHUNK = 300;

const placeholders = (count: number) =>
  Array.from({length: count}, () => '?').join(', ');

const chunk = <T,>(items: T[]) => {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += LOOKUP_CHUNK) {
    groups.push(items.slice(i, i + LOOKUP_CHUNK));
  }
  return groups;
};

const collectLookups = (sheetRows: SheetRow[]) => {
  const ids = new Set<number>();
  const codes = new Set<string>();
  const phones = new Set<string>();

  for (const row of sheetRows) {
    const id = parseUserId(row.userId) || parseUserId(row.userCode);
    const code = String(row.userCode || row.userId || '')
      .trim()
      .toUpperCase();
    const phone =
      phoneDigits(row.phone) ||
      (!id ? phoneDigits(row.userId) || phoneDigits(row.userCode) : '');
    const fallbackPhone = phoneDigits(row.userId) || phoneDigits(row.phone);
    if (id) {
      ids.add(id);
    }
    if (code.startsWith('BPJS')) {
      codes.add(code);
    }
    if (phone) {
      phones.add(phone);
    }
    if (fallbackPhone) {
      phones.add(fallbackPhone);
    }
  }

  return {
    ids: [...ids],
    codes: [...codes],
    phones: [...phones],
  };
};

const phoneTailSql = () => {
  const engine = mysql.getEngineName();
  if (engine === 'postgres') {
    return `right(regexp_replace(coalesce(u.mobile_number, ''), '[^0-9]', '', 'g'), 10)`;
  }
  return `substr(replace(replace(replace(replace(replace(ifnull(u.mobile_number, ''), '+', ''), ' ', ''), '-', ''), '(', ''), ')', ''), -10)`;
};

const loadDirectory = async (sheetRows: SheetRow[]) => {
  const wanted = collectLookups(sheetRows);
  await mysql.query('SELECT 1');
  const found: any[] = [];
  const seen = new Set<number>();
  const remember = (rows: any[]) => {
    (rows || []).forEach(row => {
      const id = Number(row.id) || 0;
      if (!id || seen.has(id)) {
        return;
      }
      seen.add(id);
      found.push(row);
    });
  };

  const selectSql = `
    SELECT u.id, u.full_name AS fullName, u.user_code AS userCode,
           u.mobile_number AS mobileNumber, u.email
    FROM users u
    WHERE u.deleted_at IS NULL
  `;

  for (const ids of chunk(wanted.ids)) {
    remember(
      await mysql.query<any[]>(
        `${selectSql} AND u.id IN (${placeholders(ids.length)})`,
        ids,
      ),
    );
  }

  for (const codes of chunk(wanted.codes)) {
    remember(
      await mysql.query<any[]>(
        `${selectSql} AND upper(u.user_code) IN (${placeholders(codes.length)})`,
        codes,
      ),
    );
  }

  const phoneExpr = phoneTailSql();
  for (const phones of chunk(wanted.phones)) {
    remember(
      await mysql.query<any[]>(
        `${selectSql} AND ${phoneExpr} IN (${placeholders(phones.length)})`,
        phones,
      ),
    );
  }

  const byId = new Map<number, DirectoryUser>();
  const byCode = new Map<string, DirectoryUser>();
  const byPhone = new Map<string, DirectoryUser[]>();

  (found || []).forEach(row => {
    const id = Number(row.id) || 0;
    if (!id) {
      return;
    }
    const user: DirectoryUser = {
      id,
      name: String(row.fullName || 'Devotee').trim() || 'Devotee',
      userCode: String(row.userCode || '').trim(),
      mobile: String(row.mobileNumber || '').trim(),
      email: String(row.email || '').trim(),
    };
    byId.set(id, user);
    if (user.userCode) {
      byCode.set(user.userCode.toUpperCase(), user);
    }
    const phone = phoneDigits(user.mobile);
    if (phone) {
      const list = byPhone.get(phone) || [];
      if (!list.some(item => item.id === id)) {
        list.push(user);
      }
      byPhone.set(phone, list);
    }
  });

  return {byId, byCode, byPhone};
};

export const matchNotificationExcel = async (
  buffer: Buffer,
  fileName = '',
): Promise<ExcelMatchResult> => {
  if (!buffer?.length) {
    const error: any = new Error('Upload an Excel file.');
    error.statusCode = 400;
    throw error;
  }

  const lower = String(fileName || '').toLowerCase();
  const oldExcel =
    (lower.endsWith('.xls') && !lower.endsWith('.xlsx')) ||
    (buffer.length >= 2 && buffer[0] === 0xd0 && buffer[1] === 0xcf);
  if (oldExcel) {
    const error: any = new Error(
      'Save the sheet as .xlsx and upload that file.',
    );
    error.statusCode = 400;
    throw error;
  }

  const sheetRows =
    lower.endsWith('.csv') || !isZipXlsx(buffer)
      ? readCsvRows(buffer)
      : await readXlsxRows(buffer);

  if (!sheetRows.length) {
    const error: any = new Error(
      'No user id or phone number found. Use a column named user_id or phone.',
    );
    error.statusCode = 400;
    throw error;
  }
  if (sheetRows.length > MAX_ROWS) {
    const error: any = new Error(`Excel can have at most ${MAX_ROWS} people.`);
    error.statusCode = 400;
    throw error;
  }

  const lookup = await loadDirectory(sheetRows);
  const matched = new Map<number, ExcelMatchUser>();
  const unmatched: ExcelUnmatchedRow[] = [];

  for (const row of sheetRows) {
    const label = [row.userId, row.userCode, row.phone]
      .filter(Boolean)
      .join(' / ');
    const id = parseUserId(row.userId) || parseUserId(row.userCode);
    const code = String(row.userCode || row.userId || '')
      .trim()
      .toUpperCase();
    const phone =
      phoneDigits(row.phone) ||
      (!id ? phoneDigits(row.userId) || phoneDigits(row.userCode) : '');

    let user: ExcelMatchUser | undefined;
    if (id) {
      user = lookup.byId.get(id);
    }
    if (!user && code.startsWith('BPJS')) {
      user = lookup.byCode.get(code);
    }
    if (!user && phone) {
      const hits = lookup.byPhone.get(phone) || [];
      if (hits.length === 1) {
        user = hits[0];
      } else if (hits.length > 1) {
        unmatched.push({
          row: row.row,
          value: label,
          reason: 'More than one account uses this phone number.',
        });
        continue;
      }
    }
    if (!user && id) {
      const fallbackPhone = phoneDigits(row.userId) || phoneDigits(row.phone);
      const hits = fallbackPhone ? lookup.byPhone.get(fallbackPhone) || [] : [];
      if (hits.length === 1) {
        user = hits[0];
      }
    }

    if (!user) {
      unmatched.push({
        row: row.row,
        value: label || '(blank)',
        reason: 'No matching user was found.',
      });
      continue;
    }
    matched.set(user.id, user);
  }

  return {
    matched: [...matched.values()],
    unmatched,
    rowCount: sheetRows.length,
  };
};

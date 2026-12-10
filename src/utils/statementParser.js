const CATEGORY_KEYWORDS = [
  {
    category: 'mercado',
    words: [
      'mercado',
      'supermercado',
      'atacadao',
      'assai',
      'carrefour',
      'pao de acucar',
      'padaria',
      'acougue',
      'hortifruti',
      'sacolao',
      'extra hiper',
      'dia %',
      'guanabara',
      'mundial',
      'mateus',
      'zaffari',
      'angeloni',
      'condor',
      'muffato',
      'feira'
    ]
  },
  {
    category: 'transporte',
    words: [
      'posto',
      'shell',
      'ipiranga',
      'br mania',
      'petrobras',
      'combustivel',
      'gasolina',
      'etanol',
      'uber',
      '99app',
      '99 pop',
      'estacionamento',
      'pedagio',
      'sem parar',
      'veloe',
      'conectcar',
      'oficina',
      'pneu',
      'ipva',
      'detran',
      'lavagem'
    ]
  },
  {
    category: 'lazer',
    words: [
      'ifood',
      'rappi',
      'ze delivery',
      'restaurante',
      'lanchonete',
      'pizzaria',
      'burger',
      'mc donalds',
      'mcdonalds',
      'bk ',
      'outback',
      'madero',
      'cafe',
      'starbucks',
      'cinema',
      'ingresso',
      'sorvete',
      'acai',
      'churrascaria',
      'sushi',
      'bar '
    ]
  },
  {
    category: 'saude',
    words: [
      'farmacia',
      'drogaria',
      'drogasil',
      'pague menos',
      'raia',
      'droga raia',
      'panvel',
      'araujo',
      'unimed',
      'hapvida',
      'amil',
      'bradesco saude',
      'hospital',
      'clinica',
      'odonto',
      'dentista',
      'exame',
      'laboratorio',
      'psicolog',
      'academia',
      'smartfit',
      'gympass',
      'wellhub'
    ]
  },
  {
    category: 'assinaturas',
    words: [
      'netflix',
      'spotify',
      'amazon prime',
      'prime video',
      'disney',
      'hbo',
      'max.com',
      'youtube',
      'icloud',
      'google one',
      'globoplay',
      'chatgpt',
      'openai',
      'apple.com',
      'microsoft',
      'canva',
      'meli+'
    ]
  },
  {
    category: 'moradia',
    words: [
      'aluguel',
      'condominio',
      'energia',
      'enel',
      'cemig',
      'copel',
      'equatorial',
      'neoenergia',
      'cpfl',
      'light',
      'sabesp',
      'sanepar',
      'copasa',
      'cagece',
      'agua',
      'esgoto',
      'gas ',
      'comgas',
      'internet',
      'fibra',
      'vivo',
      'claro',
      'tim',
      'oi fibra',
      'iptu'
    ]
  },
  {
    category: 'eletro',
    words: [
      'leroy',
      'tok stok',
      'magalu',
      'magazine luiza',
      'casas bahia',
      'ponto frio',
      'fast shop',
      'ikea',
      'madeiramadeira',
      'moveis',
      'eletro',
      'ferragens',
      'telhanorte',
      'camicado',
      'amazon',
      'mercadolivre',
      'mercado livre',
      'shopee'
    ]
  },
  {
    category: 'viagens',
    words: [
      'latam',
      'azul',
      'gol ',
      'decolar',
      'airbnb',
      'booking',
      'hotel',
      'pousada',
      'resort',
      'passagem',
      'localiza',
      'movida',
      'unidas'
    ]
  },
  {
    category: 'dizimo',
    words: ['dizimo', 'oferta igreja', 'primicias', 'igreja']
  }
];

const INCOME_KEYWORDS = [
  { category: 'salario', words: ['salario', 'pro-labore', 'pro labore', 'folha', 'adiantamento salarial', '13o', 'decimo terceiro'] },
  { category: 'aula', words: ['aula', 'mentoria', 'reforco', 'aluno', 'aluna'] },
  { category: 'venda', words: ['venda', 'encomenda', 'comissao', 'loja', 'cliente'] },
  { category: 'rendimentos', words: ['rendimento', 'dividendo', 'juros', 'cdi', 'tesouro', 'fii', 'cdb'] },
  { category: 'extra', words: ['freelance', 'freela', 'pix recebido', 'reembolso', 'cachê', 'extra'] }
];

const BILL_PAYMENT_PATTERNS = [
  'pagamento recebido',
  'pagamento de fatura',
  'pagamento fatura',
  'pagto fatura',
  'pgto fatura',
  'pagamento da fatura',
  'credito de pagamento',
  'pagamento efetuado',
  'debito automatico fatura',
  'pagamento em '
];

export function normalizeTextForMatch(text = '') {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isInvoicePaymentLine(title = '') {
  const norm = normalizeTextForMatch(title);
  if (!norm) return false;
  return BILL_PAYMENT_PATTERNS.some((pat) => norm.includes(pat));
}

export function extractInstallmentFromTitle(rawTitle = '') {
  const text = String(rawTitle || '').trim();
  if (!text) return null;

  // Evita confundir datas completas DD/MM/YYYY ou DD/MM/YY com parcelas
  const withoutFullDates = text.replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/g, ' ');

  const patterns = [
    /(?:parc(?:ela)?\.?\s*)(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b/i,
    /\((\d{1,2})\s*\/\s*(\d{1,2})\)/,
    /(?:^|[\s\-\*])(\d{1,2})\/(\d{1,2})(?=$|[\s\-\)])/
  ];

  for (const regex of patterns) {
    const match = withoutFullDates.match(regex);
    if (match) {
      const current = parseInt(match[1], 10);
      const total = parseInt(match[2], 10);
      if (current >= 1 && total >= 2 && total <= 48 && current <= total) {
        const cleanTitle = text
          .replace(match[0], ' ')
          .replace(/[\s\-–]+$/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim();
        return {
          cleanTitle: cleanTitle || text,
          installmentNumber: current,
          totalInstallments: total,
          remainingCount: Math.max(0, total - current)
        };
      }
    }
  }
  return null;
}

export function suggestCategory(title = '', type = 'expense') {
  const norm = normalizeTextForMatch(title);
  if (!norm) return type === 'income' ? 'extra' : 'outros';

  const dict = type === 'income' ? INCOME_KEYWORDS : CATEGORY_KEYWORDS;
  for (const group of dict) {
    if (group.words.some((w) => norm.includes(w))) {
      return group.category;
    }
  }
  return type === 'income' ? 'extra' : 'outros';
}

function stripInstallmentNoise(title = '') {
  const inst = extractInstallmentFromTitle(title);
  const base = inst ? inst.cleanTitle : title;
  return normalizeTextForMatch(
    String(base)
      .replace(/\(entrada\)/gi, '')
      .replace(/\(antecipada\)/gi, '')
      .replace(/[\*#]/g, ' ')
  );
}

export function suggestCategorySmart(title = '', transactionsHistory = [], type = 'expense') {
  const cleanQuery = stripInstallmentNoise(title);
  if (!cleanQuery || cleanQuery.length < 3) {
    return {
      category: type === 'income' ? 'extra' : 'outros',
      source: 'fallback'
    };
  }

  // 1. Aprendizado com o histórico recente do próprio casal
  if (Array.isArray(transactionsHistory) && transactionsHistory.length > 0) {
    const candidates = transactionsHistory.filter(
      (t) =>
        t &&
        t.type === type &&
        t.category &&
        t.category !== 'outros' &&
        (type === 'income' || t.category !== 'dizimo' || cleanQuery.includes('dizimo') || cleanQuery.includes('igreja'))
    );

    // Ordena do mais recente para o mais antigo
    const sorted = [...candidates].sort((a, b) => {
      const da = a.updatedAt || a.dueDate || '';
      const db = b.updatedAt || b.dueDate || '';
      return db.localeCompare(da);
    });

    for (const tx of sorted) {
      const txNorm = stripInstallmentNoise(tx.title);
      if (!txNorm || txNorm.length < 3) continue;
      if (
        txNorm === cleanQuery ||
        (cleanQuery.length >= 4 && txNorm.includes(cleanQuery)) ||
        (txNorm.length >= 4 && cleanQuery.includes(txNorm))
      ) {
        return {
          category: tx.category,
          source: 'history',
          matchedTitle: tx.title
        };
      }
    }
  }

  // 2. Dicionário de palavras-chave
  const kwCat = suggestCategory(title, type);
  const defaultFallback = type === 'income' ? 'extra' : 'outros';
  return {
    category: kwCat,
    source: kwCat !== defaultFallback ? 'keyword' : 'fallback'
  };
}

export function detectStatementDuplicates(items = [], existingTransactions = []) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeExisting = Array.isArray(existingTransactions) ? existingTransactions : [];

  return items.map((item) => {
    const itemNorm = stripInstallmentNoise(item.title);
    const itemTokens = itemNorm.split(' ').filter((tok) => tok.length >= 3);
    const itemAmt = Number(item.amount || 0);
    const itemPurchaseDate = item.purchaseDate || item.dueDate || '';
    const itemDueYm = (item.dueDate || '').slice(0, 7);
    const itemPurchaseYm = itemPurchaseDate.slice(0, 7);

    const duplicateTx = safeExisting.find((tx) => {
      if (!tx || tx.type !== item.type) return false;
      const txAmt = Number(tx.amount || 0);
      if (Math.abs(txAmt - itemAmt) > 0.01) return false;

      const txPurchaseDate = tx.purchaseDate || tx.dueDate || '';
      const txDueYm = (tx.dueDate || '').slice(0, 7);

      // Mesma data exata de compra
      if (itemPurchaseDate && txPurchaseDate === itemPurchaseDate) {
        const txNorm = stripInstallmentNoise(tx.title);
        if (txNorm === itemNorm) return true;
        if (itemTokens.length > 0 && itemTokens.some((tok) => txNorm.includes(tok))) return true;
      }

      // Mesmo mês de vencimento ou compra + título normalizado muito próximo
      if ((itemDueYm && txDueYm === itemDueYm) || (itemPurchaseYm && txDueYm === itemPurchaseYm)) {
        const txNorm = stripInstallmentNoise(tx.title);
        if (!txNorm || !itemNorm) return false;
        if (txNorm === itemNorm) return true;
        if (txNorm.length >= 5 && itemNorm.length >= 5 && (txNorm.includes(itemNorm) || itemNorm.includes(txNorm))) {
          return true;
        }
      }
      return false;
    });

    const isDuplicate = Boolean(duplicateTx);
    return {
      ...item,
      isDuplicate,
      duplicateOfTitle: duplicateTx ? duplicateTx.title : '',
      selected: item.isBillPayment || isDuplicate ? false : item.selected !== false
    };
  });
}

function normalizeDateToISO(raw = '') {
  const s = raw.trim();
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // DD/MM/YYYY or DD-MM-YYYY
  const br = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  // YYYYMMDD... (OFX)
  const ofx = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofx) return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
  return new Date().toISOString().slice(0, 10);
}

function parseAmount(raw = '') {
  let s = String(raw).trim().replace(/[R$\s]/g, '');
  // Brazilian format: 1.234,56 -> 1234.56
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function splitCsvLine(line, delimiter) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseStatementText(rawText = '', fileName = '', options = {}) {
  const text = rawText.trim();
  if (!text) return [];

  const existingTransactions = options.existingTransactions || [];
  const hasHistory = existingTransactions.length > 0;

  const resolveItemCategory = (title, type) => {
    if (hasHistory) {
      const smart = suggestCategorySmart(title, existingTransactions, type);
      if (smart.category && smart.source !== 'fallback') return smart.category;
    }
    return type === 'income' ? 'salario' : suggestCategory(title, 'expense');
  };

  let parsedItems = [];

  const isOfx = fileName.toLowerCase().endsWith('.ofx') || text.includes('<STMTTRN>');
  if (isOfx) {
    const blocks = text.split(/<STMTTRN>/i).slice(1);
    parsedItems = blocks
      .map((blk, idx) => {
        const getTag = (tag) => {
          const m = blk.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
          return m ? m[1].trim() : '';
        };
        const rawAmt = parseAmount(getTag('TRNAMT'));
        const title = getTag('MEMO') || getTag('NAME') || `Lançamento OFX #${idx + 1}`;
        const parsedDate = normalizeDateToISO(getTag('DTPOSTED'));
        const isBillPayment = isInvoicePaymentLine(title);
        const type = rawAmt > 0 ? 'income' : 'expense';
        const amount = Math.abs(rawAmt);
        if (amount <= 0) return null;
        const installmentInfo = type === 'expense' ? extractInstallmentFromTitle(title) : null;

        return {
          tempId: `imp-${Date.now()}-${idx}`,
          title,
          type,
          amount: Number(amount.toFixed(2)),
          purchaseDate: parsedDate,
          dueDate: parsedDate,
          category: resolveItemCategory(title, type),
          isBillPayment,
          installmentInfo,
          generateFutureInstallments: Boolean(installmentInfo && installmentInfo.remainingCount > 0),
          selected: !isBillPayment
        };
      })
      .filter(Boolean);
  } else {
    // CSV parsing
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];

    const delimiter = lines[0].includes(';') ? ';' : ',';
    const headerCols = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());
    const hasHeader = headerCols.some((h) =>
      ['data', 'date', 'valor', 'amount', 'title', 'titulo', 'descrição', 'descricao', 'historico'].some((k) =>
        h.includes(k)
      )
    );

    const dataLines = hasHeader ? lines.slice(1) : lines;
    let dateIdx = headerCols.findIndex((h) => h.includes('data') || h.includes('date'));
    let titleIdx = headerCols.findIndex((h) =>
      ['title', 'titulo', 'descri', 'historico', 'estabelecimento', 'memo'].some((k) => h.includes(k))
    );
    let amountIdx = headerCols.findIndex((h) => h.includes('valor') || h.includes('amount'));

    if (!hasHeader || dateIdx < 0) dateIdx = 0;
    if (!hasHeader || titleIdx < 0) titleIdx = 1;
    if (!hasHeader || amountIdx < 0) amountIdx = 2;

    parsedItems = dataLines
      .map((line, idx) => {
        const cols = splitCsvLine(line, delimiter);
        if (cols.length < 3) return null;
        const parsedDate = normalizeDateToISO(cols[dateIdx]);
        const title = (cols[titleIdx] || `Lançamento CSV #${idx + 1}`).replace(/^"|"$/g, '');
        const rawAmt = parseAmount(cols[amountIdx]);
        if (rawAmt === 0) return null;

        const isBillPayment = isInvoicePaymentLine(title);
        // Em faturas de cartão CSV (ex: Nubank), gastos vêm positivos e pagamentos vêm negativos
        const looksLikeCardBill = headerCols.some((h) => h === 'category' || h === 'title');
        const isIncome = looksLikeCardBill ? rawAmt < 0 : rawAmt > 0;
        const type = isIncome ? 'income' : 'expense';
        const installmentInfo = type === 'expense' ? extractInstallmentFromTitle(title) : null;

        return {
          tempId: `imp-${Date.now()}-${idx}`,
          title,
          type,
          amount: Number(Math.abs(rawAmt).toFixed(2)),
          purchaseDate: parsedDate,
          dueDate: parsedDate,
          category: resolveItemCategory(title, type),
          isBillPayment,
          installmentInfo,
          generateFutureInstallments: Boolean(installmentInfo && installmentInfo.remainingCount > 0),
          selected: !isBillPayment
        };
      })
      .filter(Boolean);
  }

  return existingTransactions.length > 0
    ? detectStatementDuplicates(parsedItems, existingTransactions)
    : parsedItems;
}

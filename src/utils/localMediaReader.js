import { suggestCategorySmart } from './statementParser';

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function runLocalOcrOnInput(input) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('por');
  try {
    const {
      data: { text }
    } = await worker.recognize(input);
    return text || '';
  } finally {
    await worker.terminate();
  }
}

export async function extractTextFromImageBase64(base64Data, mimeType = 'image/png') {
  if (!base64Data) return '';
  const dataUrl = `data:${mimeType};base64,${base64Data}`;
  return runLocalOcrOnInput(dataUrl);
}

export async function extractTextFromPdfBase64(base64Data) {
  if (!base64Data) return '';
  const pdfjsLib = await import('pdfjs-dist');
  const workerUrlMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlMod.default;

  const data = base64ToUint8Array(base64Data);
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdfDoc = await loadingTask.promise;

  let fullText = '';
  const maxPages = Math.min(pdfDoc.numPages, 12);

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();
    const items = textContent?.items || [];

    if (items.length > 0) {
      // Agrupa itens por coordenada Y aproximada para preservar linhas de fatura/extrato
      const linesByY = new Map();
      items.forEach((it) => {
        const y = Math.round((it.transform?.[5] || 0) / 4) * 4;
        if (!linesByY.has(y)) linesByY.set(y, []);
        linesByY.get(y).push(it);
      });
      const sortedYs = Array.from(linesByY.keys()).sort((a, b) => b - a);
      const pageLines = sortedYs.map((y) =>
        linesByY
          .get(y)
          .sort((a, b) => (a.transform?.[4] || 0) - (b.transform?.[4] || 0))
          .map((i) => i.str)
          .join(' ')
          .trim()
      );
      fullText += pageLines.filter(Boolean).join('\n') + '\n';
    } else if (typeof document !== 'undefined') {
      // PDF escaneado (somente imagem): renderiza no canvas e roda OCR local
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: ctx, viewport }).promise;
      const ocrTxt = await runLocalOcrOnInput(canvas);
      fullText += ocrTxt + '\n';
    }
  }

  return fullText.trim();
}

function parseBrNumber(raw) {
  if (!raw) return 0;
  let clean = String(raw).replace(/[^\d.,-]/g, '');
  if (!clean) return 0;
  if (clean.includes(',') && clean.includes('.')) {
    clean = clean.replace(/\./g, '').replace(',', '.');
  } else if (clean.includes(',')) {
    clean = clean.replace(',', '.');
  }
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export function extractTransactionsFromOcrOrPdfText(rawText, fileName = 'anexo', state = {}) {
  if (!rawText || !rawText.trim()) return [];
  const selectedMonth = state?.selectedMonth || '2026-12';
  const defaultYear = selectedMonth.slice(0, 4);
  const cards = state?.cards || [];
  const defaultCard = cards[0] || null;
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 4);

  const items = [];
  const dateAmountRegex =
    /(\d{2}\/\d{2}(?:\/\d{2,4})?)\s+(.{3,65}?)\s+(?:r\$\s*)?(-?\d{1,3}(?:\.\d{3})*,\d{2}|\d+\.\d{2})\b/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(dateAmountRegex);
    if (!m) continue;

    const rawDt = m[1];
    const rawDesc = m[2].trim();
    const val = Math.abs(parseBrNumber(m[3]));
    if (val <= 0 || val > 250000) continue;

    if (/^(saldo|total\s+da\s+fatura|pagamento\s+minimo|limite|vencimento)/i.test(rawDesc)) {
      continue;
    }

    const dtParts = rawDt.split('/');
    const day = dtParts[0].padStart(2, '0');
    const mon = dtParts[1].padStart(2, '0');
    const yr = dtParts[2]
      ? dtParts[2].length === 2
        ? `20${dtParts[2]}`
        : dtParts[2]
      : defaultYear;
    const purchaseDate = `${yr}-${mon}-${day}`;

    const instMatch = rawDesc.match(/\b(\d{1,2})\s*[\/de]+\s*(\d{1,2})\b/i);
    const instNum = instMatch ? parseInt(instMatch[1], 10) : 1;
    const instCount = instMatch ? parseInt(instMatch[2], 10) : 1;

    items.push({
      draftId: `ocr-${Date.now()}-${i}`,
      entryKind: instCount > 1 ? 'installment' : 'single',
      type: 'expense',
      title: rawDesc.replace(/\s+\d{1,2}\/\d{1,2}$/, '').trim(),
      amount: val,
      valueBasis: instCount > 1 ? 'installment_amount' : 'total',
      purchaseDate,
      paymentMethod: defaultCard ? 'Cartão de Crédito' : 'PIX',
      cardId: defaultCard?.id || '',
      category: suggestCategorySmart(rawDesc),
      owner: 'joint',
      status: 'pending',
      installmentNumber: instNum,
      installmentsCount: instCount > 1 ? instCount : 1,
      generateRemainingInstallments: instCount > 1 && instCount > instNum,
      selected: true
    });
  }

  if (items.length > 0) return items.slice(0, 60);

  // Tenta detectar múltiplos itens de cupom fiscal sem data em cada linha (Split de Nota por Categoria)
  const dtAnyMatch = lines.join('\n').match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
  const receiptDate = dtAnyMatch
    ? `${dtAnyMatch[3].length === 2 ? `20${dtAnyMatch[3]}` : dtAnyMatch[3]}-${dtAnyMatch[2]}-${dtAnyMatch[1]}`
    : `${selectedMonth}-10`;
  const receiptItemRegex = /^(.{3,48}?)\s+(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})$/i;
  const groupedByCat = new Map();
  let matchedLineCount = 0;

  for (const line of lines) {
    if (
      /^(total|subtotal|valor\s+total|valor\s+a\s+pagar|troco|desconto|icms|tributos|dinheiro|cartao|pix)/i.test(
        line
      )
    ) {
      continue;
    }
    const rm = line.match(receiptItemRegex);
    if (!rm) continue;
    const itemDesc = rm[1].replace(/^\d+\s+/, '').trim();
    const itemVal = parseBrNumber(rm[2]);
    if (!itemDesc || itemVal <= 0 || itemVal > 20000) continue;

    matchedLineCount += 1;
    const catId = suggestCategorySmart(itemDesc) || 'outros';
    if (!groupedByCat.has(catId)) {
      groupedByCat.set(catId, { catId, total: 0, labels: [] });
    }
    const g = groupedByCat.get(catId);
    g.total = Number((g.total + itemVal).toFixed(2));
    if (g.labels.length < 3) g.labels.push(itemDesc);
  }

  if (matchedLineCount >= 2 && groupedByCat.size >= 2) {
    const splitDrafts = [];
    let idx = 0;
    groupedByCat.forEach((g) => {
      idx += 1;
      splitDrafts.push({
        draftId: `ocr-split-${Date.now()}-${idx}`,
        entryKind: 'single',
        type: 'expense',
        title: `Cupom (${g.labels.join(', ')})`.slice(0, 55),
        amount: g.total,
        valueBasis: 'total',
        purchaseDate: receiptDate,
        paymentMethod: defaultCard ? 'Cartão de Crédito' : 'PIX',
        cardId: defaultCard?.id || '',
        category: g.catId,
        owner: 'joint',
        status: 'pending',
        selected: true
      });
    });
    return splitDrafts;
  }

  // Fallback para comprovante único (PIX / Cupom Fiscal / Nota): busca Valor Total + Recebedor + Data
  const fullJoined = lines.join('\n');
  const totalMatch =
    fullJoined.match(
      /(?:valor\s+total|total\s+a\s+pagar|valor\s+pago|valor\s+do\s+pix|valor)[\s:]*r?\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i
    ) || fullJoined.match(/r\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i);

  if (totalMatch) {
    const val = parseBrNumber(totalMatch[1]);
    if (val > 0) {
      const dtMatch = fullJoined.match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
      const purchaseDate = dtMatch
        ? `${dtMatch[3].length === 2 ? `20${dtMatch[3]}` : dtMatch[3]}-${dtMatch[2]}-${dtMatch[1]}`
        : `${selectedMonth}-10`;
      const merchantMatch = fullJoined.match(
        /(?:para|recebedor|favorecido|estabelecimento|loja)[\s:]+([^\n]{3,45})/i
      );
      const isPix = /\bpix\b|comprovante|transferencia/i.test(fullJoined);
      const title = (merchantMatch?.[1] || lines[0] || fileName.replace(/\.[^.]+$/, '')).slice(
        0,
        45
      );

      return [
        {
          draftId: `ocr-single-${Date.now()}`,
          entryKind: 'single',
          type: 'expense',
          title,
          amount: val,
          valueBasis: 'total',
          purchaseDate,
          paymentMethod: isPix ? 'PIX' : defaultCard ? 'Cartão de Crédito' : 'PIX',
          cardId: isPix ? '' : defaultCard?.id || '',
          category: suggestCategorySmart(title + ' ' + fullJoined.slice(0, 200)),
          owner: 'joint',
          status: isPix ? 'paid' : 'pending',
          selected: true
        }
      ];
    }
  }

  return [];
}

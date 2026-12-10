import { describe, it, expect } from 'vitest';
import {
  parseStatementText,
  suggestCategory,
  suggestCategorySmart,
  isInvoicePaymentLine,
  extractInstallmentFromTitle,
  detectStatementDuplicates
} from './statementParser';

describe('suggestCategory & suggestCategorySmart', () => {
  it('categorizes common Brazilian merchants accurately', () => {
    expect(suggestCategory('IFOOD *PIZZARIA')).toBe('lazer');
    expect(suggestCategory('POSTO SHELL CENTRO')).toBe('transporte');
    expect(suggestCategory('ATACADAO S.A.')).toBe('mercado');
    expect(suggestCategory('DROGASIL FILIAL 12')).toBe('saude');
    expect(suggestCategory('NETFLIX.COM')).toBe('assinaturas');
  });

  it('learns from the couple transaction history before falling back to keywords', () => {
    const history = [
      {
        id: 'tx-1',
        type: 'expense',
        title: 'Empório São Bento',
        category: 'mercado',
        dueDate: '2026-10-15'
      },
      {
        id: 'tx-2',
        type: 'expense',
        title: 'Dr. Ricardo Dermato',
        category: 'saude',
        dueDate: '2026-11-02'
      }
    ];

    const learned = suggestCategorySmart('Emporio Sao Bento', history, 'expense');
    expect(learned.category).toBe('mercado');
    expect(learned.source).toBe('history');

    const keywordMatch = suggestCategorySmart('Spotify Duo', history, 'expense');
    expect(keywordMatch.category).toBe('assinaturas');
    expect(keywordMatch.source).toBe('keyword');
  });
});

describe('isInvoicePaymentLine & extractInstallmentFromTitle', () => {
  it('identifies credit card bill payment lines so they do not inflate income', () => {
    expect(isInvoicePaymentLine('Pagamento recebido')).toBe(true);
    expect(isInvoicePaymentLine('PAGAMENTO DE FATURA PELO APP')).toBe(true);
    expect(isInvoicePaymentLine('Supermercado Atacadão')).toBe(false);
  });

  it('extracts installment info accurately without confusing dates', () => {
    expect(extractInstallmentFromTitle('MAGALU *GELADEIRA 03/10')).toMatchObject({
      cleanTitle: 'MAGALU *GELADEIRA',
      installmentNumber: 3,
      totalInstallments: 10,
      remainingCount: 7
    });

    expect(extractInstallmentFromTitle('Seguro Auto - Parcela 2 de 4')).toMatchObject({
      cleanTitle: 'Seguro Auto',
      installmentNumber: 2,
      totalInstallments: 4,
      remainingCount: 2
    });

    expect(extractInstallmentFromTitle('Compra 10/11/2026')).toBeNull();
  });
});

describe('parseStatementText & detectStatementDuplicates', () => {
  it('parses Nubank-style CSV statement', () => {
    const csv = `date,category,title,amount
2026-11-10,transporte,Posto Ipiranga,180.50
2026-11-11,alimentacao,Ifood *Burger,64.90`;
    const items = parseStatementText(csv, 'fatura.csv');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      title: 'Posto Ipiranga',
      amount: 180.5,
      purchaseDate: '2026-11-10',
      dueDate: '2026-11-10',
      category: 'transporte',
      type: 'expense'
    });
    expect(items[1].category).toBe('lazer');
  });

  it('unselects bill payment lines and flags duplicates against existing transactions', () => {
    const existing = [
      {
        id: 'tx-existing',
        type: 'expense',
        title: 'Geladeira Brastemp',
        amount: 600,
        purchaseDate: '2026-11-05',
        dueDate: '2026-11-22'
      }
    ];
    const csv = `date,category,title,amount
2026-11-04,,Pagamento recebido,-1500.00
2026-11-05,casa,Geladeira Brastemp 03/08,600.00
2026-11-09,lazer,Cinema Shopping 01/02,90.00`;

    const parsed = parseStatementText(csv, 'nubank.csv', { existingTransactions: existing });
    expect(parsed).toHaveLength(3);

    // 1. Pagamento de fatura ignorado por padrão
    expect(parsed[0].isBillPayment).toBe(true);
    expect(parsed[0].selected).toBe(false);

    // 2. Duplicata detectada e desmarcada por padrão
    expect(parsed[1].isDuplicate).toBe(true);
    expect(parsed[1].selected).toBe(false);

    // 3. Compra nova selecionada com parcela detectada
    expect(parsed[2].isDuplicate).toBe(false);
    expect(parsed[2].selected).toBe(true);
    expect(parsed[2].installmentInfo).toMatchObject({
      installmentNumber: 1,
      totalInstallments: 2,
      remainingCount: 1
    });

    // Re-checagem caso mude o vencimento da fatura
    const rechecked = detectStatementDuplicates(parsed, existing);
    expect(rechecked[1].isDuplicate).toBe(true);
  });

  it('parses OFX bank statement blocks', () => {
    const ofx = `<OFX>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261108120000
<TRNAMT>-245.30
<MEMO>ATACADAO SUPERMERCADO
</STMTTRN>
</OFX>`;
    const items = parseStatementText(ofx, 'extrato.ofx');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'ATACADAO SUPERMERCADO',
      amount: 245.3,
      dueDate: '2026-11-08',
      category: 'mercado',
      type: 'expense'
    });
  });
});

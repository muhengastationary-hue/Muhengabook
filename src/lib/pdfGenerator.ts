import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Business, Sale } from '../db';
import { formatCurrency, formatDate } from './utils';

const buildInvoicePDF = (sale: Sale, business: Business | null) => {
  const doc = new jsPDF();
  const dark = '#0f172a';
  const primary = '#22b8a0';
  const muted = '#64748b';
  const border = '#dbe5ef';

  const subtotal = sale.subtotal ?? sale.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discountAmount = sale.discountAmount ?? 0;
  const taxAmount = sale.taxAmount ?? 0;
  const additionalCharges = sale.additionalCharges ?? 0;
  const receivedAmount = sale.amountPaid ?? 0;
  const balanceDue = Math.max(0, sale.totalAmount - receivedAmount);
  const invoiceNumber = sale.invoiceNumber ?? sale.id ?? 1;
  const discountLabel = sale.discountMode === 'percent' && (sale.discountPercent ?? 0) > 0
    ? `Discount (${sale.discountPercent}%):`
    : 'Discount:';
  const taxLabel = sale.taxMode === 'percent' && (sale.taxPercent ?? 0) > 0
    ? `Tax (${sale.taxPercent}%):`
    : 'Tax:';

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(dark);
  doc.setFontSize(14);
  doc.text(business?.name || 'Muhenga', 14, 14);
  doc.setTextColor(primary);
  doc.text('MuhengaBook', 196, 14, { align: 'right' });

  doc.setTextColor(dark);
  doc.setFontSize(15);
  doc.text('SALES DETAILS', 105, 28, { align: 'center' });

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Party: ${sale.customerName || 'Walk-in customer'}`, 14, 40);
  doc.text(`Phone No: ${sale.customerPhone || '-'}`, 14, 46);
  doc.text(`Invoice No: ${invoiceNumber}`, 132, 40);
  doc.text(`Invoice Date: ${formatDate(sale.date)}`, 132, 46);
  doc.text(`Payment Mode: ${sale.paymentType === 'credit' ? 'Credit' : 'Cash'}`, 132, 52);

  autoTable(doc, {
    startY: 58,
    head: [['S.N', 'Name', 'Quantity', 'Rate', 'Amount']],
    body: sale.items.map((item, index) => [
      index + 1,
      item.name,
      item.quantity,
      formatCurrency(item.price),
      formatCurrency(item.price * item.quantity),
    ]),
    theme: 'grid',
    margin: { left: 14, right: 14 },
    headStyles: {
      fillColor: primary,
      textColor: '#ffffff',
      fontStyle: 'bold',
      lineColor: border,
    },
    bodyStyles: {
      textColor: dark,
      lineColor: border,
      lineWidth: 0.2,
    },
    alternateRowStyles: {
      fillColor: '#f8fafc',
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 32, halign: 'right' },
    },
  });

  const tableEndY = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  const summaryX = 132;
  let y = tableEndY + 10;
  const summaryRows: Array<[string, string, boolean]> = [
    ['Subtotal:', formatCurrency(subtotal), false],
    [discountLabel, formatCurrency(discountAmount), false],
    [taxLabel, formatCurrency(taxAmount), false],
  ];

  if (additionalCharges > 0) {
    summaryRows.push(['Additional Charges:', formatCurrency(additionalCharges), false]);
  }

  summaryRows.push(
    ['Total Amount:', formatCurrency(sale.totalAmount), false],
    ['Received Amount:', formatCurrency(receivedAmount), false],
  );

  if (balanceDue > 0) {
    summaryRows.push(['Amount Due', formatCurrency(balanceDue), true]);
  }

  summaryRows.forEach(([label, value, highlighted]) => {
    doc.setFont('helvetica', highlighted ? 'bold' : 'normal');
    doc.setFontSize(highlighted ? 12 : 9);
    doc.setTextColor(highlighted ? dark : muted);
    doc.text(label, summaryX, y);
    doc.text(value, 196, y, { align: 'right' });
    if (highlighted) {
      doc.setDrawColor(border);
      doc.line(summaryX, y + 2, 196, y + 2);
    }
    y += highlighted ? 10 : 6;
  });

  if (sale.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(dark);
    doc.text('Notes / Remarks', 14, Math.max(y, tableEndY + 32));
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(muted);
    doc.setFontSize(9);
    doc.text(sale.notes, 14, Math.max(y, tableEndY + 38), { maxWidth: 182 });
  }

  return doc;
};

export const getInvoiceFileName = (sale: Sale) => `MuhengaBook_Receipt_${sale.invoiceNumber ?? sale.id}.pdf`;

export const generateInvoicePDF = (sale: Sale, business: Business | null) => {
  const doc = buildInvoicePDF(sale, business);
  doc.save(getInvoiceFileName(sale));
};

export const shareInvoicePDF = async (sale: Sale, business: Business | null) => {
  const doc = buildInvoicePDF(sale, business);
  const fileName = getInvoiceFileName(sale);
  const pdfBlob = doc.output('blob');
  const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

  if (navigator.share && navigator.canShare?.({ files: [pdfFile] })) {
    await navigator.share({
      title: `${business?.name || 'MuhengaBook'} Receipt`,
      text: `Receipt #${sale.invoiceNumber ?? sale.id} - ${formatCurrency(sale.totalAmount)}`,
      files: [pdfFile],
    });
    return;
  }

  doc.save(fileName);
};

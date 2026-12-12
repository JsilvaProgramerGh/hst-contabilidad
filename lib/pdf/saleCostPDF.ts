import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { analysisTotals, type SaleAnalysis } from '../sale-cost-analysis';
import { money } from '../accounting';
import { saleSummaryPDF } from './saleSummaryPDF';

const percent=(n:number|null)=>n===null?'Sin datos':`${n.toFixed(2)} %`;
export function saleCostPDF(analysis:SaleAnalysis,options:{detailed?:boolean}={}) {
  if(!options.detailed)return saleSummaryPDF(analysis);
  const totals=analysisTotals(analysis);
  const doc=new jsPDF({unit:'mm',format:'a4',compress:true});
  const ink='#152a40',muted='#53677c',teal='#14796f';
  const label=analysis.invoice?`Factura ${analysis.invoice}`:'Venta sin número de factura';
  doc.setFillColor(ink).rect(0,0,210,42,'F');
  doc.setTextColor('#8ee2d0').setFontSize(9).setFont('helvetica','bold').text('HST GLOBAL STORE  /  CONTROL INTERNO',14,13);
  doc.setTextColor('#ffffff').setFontSize(22).text('Informe de rentabilidad',14,25);
  doc.setFont('helvetica','normal').setFontSize(9).text('Costos, gastos e IVA de una venta específica',14,33);
  const base={theme:'striped' as const,margin:{left:14,right:14,top:23,bottom:20},
    styles:{font:'helvetica',fontSize:8,cellPadding:2.3,textColor:ink,overflow:'linebreak' as const},
    headStyles:{fillColor:ink,textColor:'#ffffff',fontStyle:'bold' as const},
    alternateRowStyles:{fillColor:'#f1f5f8'},showHead:'everyPage' as const,rowPageBreak:'avoid' as const};
  let y=48;
  const after=()=> (doc as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY+8;
  const title=(text:string)=>{if(y>242){doc.addPage();y=26;}doc.setFont('helvetica','bold').setFontSize(12).setTextColor(ink).text(text,14,y);y+=4;};
  autoTable(doc,{...base,startY:y,theme:'plain',body:[
    ['Factura de venta',analysis.invoice||'Sin número','Orden de compra',analysis.purchase_order||'No indicada'],
    ['Cliente',analysis.customer||'No indicado','Fecha del análisis',analysis.dated],
    ['Tipo',analysis.stage==='prevista'?'Venta prevista / simulación':'Venta realizada (datos registrados)','Estado de los datos',totals.issues.length?'Información incompleta':'Información completa'],
  ],columnStyles:{0:{cellWidth:30,fontStyle:'bold'},1:{cellWidth:61},2:{cellWidth:31,fontStyle:'bold'},3:{cellWidth:60}}});y=after();
  // Three compact cards, always kept together on the first page.
  const cards=[['Venta sin IVA',money(totals.sell)],['Costo total asignado',money(totals.cost)],['Ganancia de esta venta',money(totals.gain)]];
  cards.forEach(([name,value],i)=>{const x=14+i*62;doc.setFillColor(i===2?'#e5f4ef':'#f1f5f8').roundedRect(x,y,58,23,2,2,'F');
    doc.setFont('helvetica','normal').setFontSize(8).setTextColor(muted).text(name,x+4,y+7);
    doc.setFont('helvetica','bold').setFontSize(value.length>18?10:17).setTextColor(i===2&&totals.gain!==null&&totals.gain<0?'#b13f42':ink).text(value,x+4,y+17);});
  y+=31;
  title('1. Resumen de la operación');
  autoTable(doc,{...base,startY:y,head:[['Concepto','Importe / resultado']],body:[
    ['Venta sin IVA',money(totals.sell)],['IVA de la venta',money(totals.outputVAT)],['Total de factura estimado (con IVA)',money(totals.invoiceTotal)],
    ['Compra de productos sin IVA (solo cantidad destinada a esta venta)',money(totals.buy)],
    ['Costo de productos: compra + IVA no recuperable + cargos por producto',money(totals.productCost)],
    ['Otros gastos asignados (incluyen IVA no recuperable)',money(totals.expenseCost)],
    ['Ganancia después de los costos y gastos registrados',money(totals.gain)],
    ['Aumento sobre el precio de compra de los productos',percent(totals.markup)],['Margen de la operación sobre venta sin IVA',percent(totals.margin)],
  ],columnStyles:{1:{cellWidth:42,halign:'right'}},didParseCell(data){if(data.section==='body'&&data.row.index===6){data.cell.styles.fillColor='#e5f4ef';data.cell.styles.fontStyle='bold';}}});y=after();
  title('2. Productos, compra y venta');
  autoTable(doc,{...base,startY:y,head:[['Producto / proveedor','Cant.','Compra unit.','Venta unit.','Costo total','Venta neta','Ganancia']],
    body:analysis.lines.map((r,i)=>{const p=totals.lines[i];return [
      `${r.product}${r.details?`\n${r.details}`:''}\nProveedor: ${r.supplier}${r.supplier_ruc?` · RUC ${r.supplier_ruc}`:''}\nCompra: ${r.reference||'sin referencia'} · ${r.dated}\nPresentación: ${r.pack} ${r.unit}\nAumento: ${percent(p.markup)}`,
      String(r.qty),money(r.buy),money(r.sell),money(p.cost),money(p.sell),money(p.gain),
    ];}),columnStyles:{0:{cellWidth:61},1:{cellWidth:12,halign:'right'},2:{cellWidth:21,halign:'right'},3:{cellWidth:21,halign:'right'},4:{cellWidth:23,halign:'right'},5:{cellWidth:22,halign:'right'},6:{cellWidth:22,halign:'right'}}});y=after();
  title('3. Detalle de gastos adicionales');
  autoTable(doc,{...base,startY:y,head:[['Concepto / proveedor / comprobante','Sin IVA','IVA','Crédito IVA','Costo asignado']],body:analysis.expenses.length?analysis.expenses.map((e,i)=>[
    `${e.description}${e.supplier?`\n${e.supplier}`:''}${e.reference?` · ${e.reference}`:''}`,money(e.net),money(e.vat),money(totals.expenses[i].credit),money(totals.expenses[i].cost),
  ]):[[{content:'No se registraron gastos adicionales para esta venta.',colSpan:5}]],columnStyles:{0:{cellWidth:78},1:{cellWidth:26,halign:'right'},2:{cellWidth:26,halign:'right'},3:{cellWidth:26,halign:'right'},4:{cellWidth:26,halign:'right'}}});y=after();
  title('4. IVA de esta operación');
  autoTable(doc,{...base,startY:y,head:[['Concepto','Valor']],body:[
    ['IVA de productos comprados y gastos registrados',money(totals.inputVAT)],['Crédito IVA elegible de compras y gastos',money(totals.credit)],
    ['IVA de los productos vendidos',money(totals.outputVAT)],['Diferencia estimada: IVA de venta menos crédito elegible',money(totals.vatBalance)],
  ],columnStyles:{1:{cellWidth:45,halign:'right'}},foot:[['Saldo positivo: por cubrir. Saldo negativo: crédito estimado.','']],showFoot:'lastPage',footStyles:{fillColor:teal,textColor:'#ffffff',fontSize:8}});y=after();
  if(analysis.sources?.length){
    title('Comprobantes usados como referencia');
    autoTable(doc,{...base,startY:y,head:[['Tipo / comprobante','Emisor / RUC','Subtotal','IVA completo','Total']],body:analysis.sources.map(s=>[
      `${s.mode} · ${s.document.number||'sin número'}\n${s.document.issued||'sin fecha'}\n${s.fileName}`,
      `${s.document.issuer.name||'No leído'}\nRUC: ${s.document.issuer.ruc||'No leído'}`,
      money(s.document.subtotal),money(s.document.vatTotal),money(s.document.total),
    ]),columnStyles:{0:{cellWidth:52},1:{cellWidth:55},2:{cellWidth:25,halign:'right'},3:{cellWidth:25,halign:'right'},4:{cellWidth:25,halign:'right'}}});y=after();
  }
  title('Cómo interpretar este informe');
  const notes=[
    'Ganancia = venta sin IVA - costos de productos - gastos asignados. No equivale al dinero cobrado ni al efectivo disponible.',
    'El aumento compara precio de compra y precio de venta. El margen indica qué parte de la venta queda como ganancia.',
    'Los costos corresponden a la cantidad destinada a esta venta; no incluyen mercadería restante ni otros gastos no registrados.',
    'El saldo de IVA es una estimación de esta operación, no una declaración al SRI. No incluye retenciones, saldos de otros períodos ni otros comprobantes.',
    ...(analysis.sources?.length?['Los importes de los comprobantes de referencia corresponden al documento completo. El cálculo de esta venta utiliza solo los productos, cantidades y gastos asignados; no vuelve a restar el IVA completo de cada factura.']:[]),
    ...(analysis.stage==='prevista'?['Esta venta es prevista: los importes representan una simulación, no una venta emitida o cobrada.']:[]),
    ...(totals.issues.length?[`Faltan datos: ${totals.issues.join(' ')}`]:[]),
    ...(analysis.notes?[`Notas de la operación: ${analysis.notes}`]:[]),
  ];
  autoTable(doc,{...base,startY:y,theme:'plain',body:notes.map(n=>[n]),styles:{...base.styles,fontSize:8.5,textColor:muted,cellPadding:2}});
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);
    if(page>1){doc.setFont('helvetica','bold').setFontSize(9).setTextColor(ink).text('HST GLOBAL STORE · Informe de rentabilidad',14,12);}
    doc.setDrawColor('#d5dfe7').line(14,282,196,282);
    doc.setFont('helvetica','normal').setFontSize(8).setTextColor(muted);
    doc.text(doc.splitTextToSize(`${label} · Informe interno`,138)[0],14,288);
    doc.text(`Página ${page} de ${pages}`,196,288,{align:'right'});
  }
  return doc;
}
export const saleCostFilename=(a:SaleAnalysis)=>`HST-Rentabilidad-${(a.invoice||a.id).replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,80)}.pdf`;


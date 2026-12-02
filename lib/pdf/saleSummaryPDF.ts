import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { analysisTotals, type SaleAnalysis } from '../sale-cost-analysis';
import { money } from '../accounting';

const cash=(n:number|null)=>n===null?'Pendiente':money(n);
const pct=(n:number|null)=>n===null?'Pendiente':`${n.toFixed(2)}%`;
const unit=(n:number|null)=>n===null?'Pendiente':`$${n.toFixed(4).replace(/0+$/,'').replace(/\.$/,'')}`;
export function saleSummaryPDF(a:SaleAnalysis){
  const t=analysisTotals(a),doc=new jsPDF({unit:'mm',format:'a4',compress:true});
  const ink='#183449',muted='#607383',green='#087662',pale='#eaf7f2';
  const date=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s.split('-').reverse().join('/'):s;
  const base={margin:{left:14,right:14,top:22,bottom:18},theme:'striped' as const,
    styles:{font:'helvetica',fontSize:9,cellPadding:2,textColor:ink,overflow:'linebreak' as const},
    headStyles:{fillColor:ink,textColor:'#ffffff',fontStyle:'bold' as const},alternateRowStyles:{fillColor:'#f3f6f8'},rowPageBreak:'avoid' as const};
  let y=17;
  doc.setFont('helvetica','bold').setFontSize(10).setTextColor(green).text('HST GLOBAL STORE',14,y);
  doc.setFontSize(21).setTextColor(ink).text('Resultado de tu venta',14,y+=10);
  doc.setFontSize(9).setFont('helvetica','normal').setTextColor(muted).text(`${a.stage==='prevista'?'VENTA PREVISTA':'VENTA REALIZADA'}  ·  ${date(a.dated)}  ·  Informe interno`,14,y+=7);
  y+=5;
  autoTable(doc,{...base,theme:'plain',startY:y,body:[['Factura',a.invoice||'Sin número','Orden de compra',a.purchase_order||'No indicada'],['Cliente',{content:a.customer||'No indicado',colSpan:3}]],columnStyles:{0:{cellWidth:20,fontStyle:'bold'},1:{cellWidth:68},2:{cellWidth:32,fontStyle:'bold'},3:{cellWidth:62}}});
  const after=()=> (doc as jsPDF&{lastAutoTable:{finalY:number}}).lastAutoTable.finalY+6;
  y=after();
  const cards=[['VENDISTE SIN IVA',cash(t.sell)],['TE COSTÓ',cash(t.cost)],['TU GANANCIA',cash(t.gain)]];
  cards.forEach(([label,value],i)=>{const x=14+i*62;doc.setFillColor(i===2?pale:'#f1f5f8').roundedRect(x,y,58,22,2,2,'F');doc.setTextColor(muted).setFontSize(8).text(label,x+4,y+6);doc.setFont('helvetica','bold').setFontSize(19).setTextColor(i===2?(t.gain!==null&&t.gain<0?'#ad3345':green):ink).text(value,x+4,y+16);doc.setFont('helvetica','normal');});y+=29;
  const heading=(title:string)=>{if(y>254){doc.addPage();y=24;}doc.setFont('helvetica','bold').setFontSize(11).setTextColor(ink).text(title,14,y);y+=4;};
  heading('Qué compraste y a cuánto lo vendiste');
  autoTable(doc,{...base,startY:y,head:[['Producto / proveedor','Cant.','Compra / ud.','Venta / ud.','Ganancia']],body:a.lines.map((r,i)=>[
    `${r.product}${r.details?`\n${r.details}`:''}\n${r.supplier||'Compra pendiente'}${r.reference?` · ${r.reference}`:''}\n${r.pack} ${r.unit} por presentación`,String(r.qty),unit(r.buy),unit(r.sell),cash(t.lines[i].gain)
  ]),columnStyles:{0:{cellWidth:88},1:{cellWidth:12,halign:'right'},2:{cellWidth:28,halign:'right'},3:{cellWidth:28,halign:'right'},4:{cellWidth:26,halign:'right'}}});y=after();
  heading('Así se obtiene tu ganancia');
  autoTable(doc,{...base,startY:y,theme:'plain',body:[
    ['Venta sin IVA',cash(t.sell)],['Menos: compra de los productos vendidos',cash(t.buy)],
    ['Menos: IVA no recuperable y cargos por producto',cash(t.productCost===null||t.buy===null?null:Math.round((t.productCost-t.buy)*100)/100)],
    ['Menos: envío y otros gastos de esta venta',cash(t.expenseCost)],['Ganancia de esta venta',cash(t.gain)],
  ],columnStyles:{0:{cellWidth:140},1:{cellWidth:42,halign:'right'}},didParseCell(d){if(d.section==='body'&&d.row.index===4){d.cell.styles.fillColor=pale;d.cell.styles.fontStyle='bold';}}});y=after();
  doc.setFontSize(9).setFont('helvetica','normal').setTextColor(muted).text(`Aumento sobre compra: ${pct(t.markup)}     |     Margen: ${pct(t.margin)} de la venta sin IVA`,14,y);y+=9;
  heading('IVA, separado de tu ganancia');
  const taxLabel=t.vatBalance===null?'IVA pendiente de calcular':t.vatBalance<0?'Crédito IVA estimado a favor':'Diferencia de IVA estimada';
  autoTable(doc,{...base,startY:y,theme:'plain',body:[['IVA que cobras en la venta',cash(t.outputVAT)],['IVA pagado en compras y gastos de esta venta',cash(t.inputVAT)],['Parte que puedes descontar (crédito elegible)',cash(t.credit)],[taxLabel,cash(t.vatBalance===null?null:Math.abs(t.vatBalance))]],columnStyles:{0:{cellWidth:140},1:{cellWidth:42,halign:'right'}},didParseCell(d){if(d.section==='body'&&d.row.index===3)d.cell.styles.fontStyle='bold';}});y=after();
  const messages=[`Total de tu factura con IVA: ${cash(t.invoiceTotal)}. La ganancia no es dinero disponible en caja.`,
    'El IVA recuperable no se resta dos veces. La diferencia de IVA es una estimación de esta venta, no una declaración al SRI.',
    ...(t.issues.length?[`Pendiente: ${a.lines.filter(r=>r.buy===null).length} productos sin costo. Confirma los valores e IVA pendientes antes de interpretar la ganancia.`]:[]),
    ...(a.expenses.length?[`Gastos incluidos: ${a.expenses.map(e=>`${e.description}: ${cash(e.net)} sin IVA`).join('; ')}.`]:[]),
    ...(a.notes?[`Notas: ${a.notes}`]:[])];
  autoTable(doc,{...base,startY:y,theme:'plain',body:messages.map(s=>[s]),styles:{...base.styles,fontSize:8,textColor:muted,cellPadding:1.2}});
  const pages=doc.getNumberOfPages();for(let p=1;p<=pages;p++){doc.setPage(p);if(p>1)doc.setFontSize(9).setTextColor(ink).text('HST · Resultado de tu venta',14,12);doc.setDrawColor('#d7e2e7').line(14,281,196,281);doc.setFont('helvetica','normal').setFontSize(8).setTextColor(muted).text(`Factura ${a.invoice||'sin número'} · Informe interno`,14,287);doc.text(`Página ${p} de ${pages}`,196,287,{align:'right'});}
  return doc;
}


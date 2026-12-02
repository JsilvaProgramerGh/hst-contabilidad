import { positionedInvoiceText, type TextSpan } from './invoice-text';

/** Reads only the embedded text layer; never renders images or calls an AI service. */
export async function readInvoicePDF(bytes:ArrayBuffer,signal:AbortSignal):Promise<string>{
  const pdfjs=await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
  const task=pdfjs.getDocument({data:new Uint8Array(bytes.slice(0)),useSystemFonts:true});
  const cancel=()=>{void task.destroy();};signal.addEventListener('abort',cancel,{once:true});
  try{
    if(signal.aborted)throw new Error('Lectura cancelada.');
    const pdf=await task.promise;if(pdf.numPages>30)throw new Error('Lee hasta 30 páginas por archivo. Divide el PDF en partes.');
    const spans:TextSpan[]=[];let emptyPages=0;
    for(let n=1;n<=pdf.numPages;n++){
      if(signal.aborted)throw new Error('Lectura cancelada.');
      const page=await pdf.getPage(n),viewport=page.getViewport({scale:1}),content=await page.getTextContent();let text='';
      for(const item of content.items){if(!('str' in item))continue;const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);text+=item.str;spans.push({text:item.str,x,y,width:item.width,height:item.height,page:n});}
      if(text.trim().length<10)emptyPages++;
      page.cleanup();
    }
    if(!spans.some(s=>s.text.trim().length>2))throw new Error('Este PDF no contiene texto seleccionable; parece un escaneo. Pega el texto de la factura o usa su XML del SRI.');
    if(emptyPages)throw new Error('El PDF tiene páginas sin texto legible. Para evitar omitir productos, usa una versión con texto completo o su XML del SRI.');
    return positionedInvoiceText(spans);
  }catch(error){if(error instanceof Error&&error.name==='PasswordException')throw new Error('El PDF está protegido con contraseña. Usa una copia sin contraseña.');throw error;}
  finally{signal.removeEventListener('abort',cancel);await task.destroy();}
}

import { decimalInput } from './decimal-input';
export function quotePriceFromCost(costText:string,markupText:string){
  const costValue=decimalInput(costText,4),markupValue=decimalInput(markupText,4);
  if(costValue===''||markupValue==='')return null;
  const cost=Number(costValue),markup=Number(markupValue);
  const price=Math.round((cost*(1+markup/100)+Number.EPSILON)*100)/100;
  if(!Number.isFinite(price)||price>1e9)throw new Error('El precio calculado supera el límite admitido.');
  return {cost,markup,price};
}


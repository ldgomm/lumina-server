import {sheetFields} from '../../assistant/review.mjs';
import {esc} from './components.mjs';

// Examples are plain text, never field defaults or part of the submitted sheet.
const examples=[
  ['Cafetería','Café filtrado | $2.50\nTostada de queso | $3.50',
    'Abrimos de lunes a sábado de 8 a 18. Tenemos mesas en la terraza.',
    'De tú y con frases cortas. Pregunta si el pedido es para llevar.',
    'Cuando pregunten por alérgenos o necesiten cambiar un pedido.'],
  ['Citas','Corte | $12.00\nPeinado | desde $16.00 por sesión',
    'Atendemos de martes a sábado de 10 a 19. Hay parqueadero al lado del local.',
    'Saluda por el nombre si lo conoces. Evita los tecnicismos.',
    'Para resolver reclamos o consultar un servicio a domicilio.'],
  ['Tienda','Cuaderno de hojas lisas | $6.00\nAgenda de bolsillo | $9.50',
    'Atención de lunes a viernes de 9 a 17. El retiro en tienda es gratuito.',
    'De usted. Explica las diferencias entre los productos.',
    'Para devoluciones, cambios y pedidos al por mayor.']
];
const keys=Object.keys(sheetFields);
const go=(key,caption)=>'<button type="button" class="secondary" hidden data-guide-edit="'+key+'">'+esc(caption)+'</button>';

export function sheetGuide(){
  return '<details class="disclosure ai-sheet-tips"><summary>¿Qué escribo en mi ficha?</summary>'+
    '<div><p>Solo necesitas completar los productos o servicios. Añade datos que puedas compartir con tus clientes. Configura los cupos por separado en Agenda.</p>'+
    '<div class="ai-example-tabs" role="group" aria-label="Ejemplos por negocio" hidden>'+
    examples.map(([title],i)=>'<button type="button" data-guide-pick="'+i+'">'+title+'</button>').join('')+'</div>'+
    examples.map(([title,...fields],i)=>'<section data-guide-example="'+i+'"><h3>Ejemplo de '+title.toLowerCase()+'</h3>'+
      fields.map((item,index)=>'<div><strong>'+esc(sheetFields[keys[index]][0])+'</strong><p>'+esc(item)+'</p>'+
        go(keys[index],['Escribir mi oferta','Añadir horarios','Elegir mi tono','Indicar cuándo derivar'][index])+'</div>').join('')+
    '</section>').join('')+'<small>Estos ejemplos quedan fuera del borrador.</small></div></details>';
}

export function sheetCheck(p){
  const approved=p.review_state==='APPROVED';
  const prior=approved?'Ficha aprobada':p.submitted_at?'Última ficha enviada':'';
  const note=approved&&p.update?.state==='PENDING'?
    'Hay una solicitud pendiente. Al enviar, reemplazarás el texto que revisa Admin.':
    p.review_state==='PENDING'?'Al enviar de nuevo, actualizarás la solicitud pendiente.':
    'Solo el botón de envío comparte tu ficha con Admin.';
  return '<details class="disclosure ai-sheet-check" data-sheet-check hidden><summary>Revisar antes de enviar <small></small></summary>'+
    '<div><p>'+note+'</p>'+keys.map(key=>'<section data-check-field="'+key+'"><h3>'+esc(sheetFields[key][0])+'</h3>'+
      '<div>'+(prior?'<div><strong>'+prior+'</strong><p data-before>'+esc(p[key])+'</p></div>':'')+
      '<div><strong>Tu propuesta</strong><p data-after></p></div></div>'+
      go(key,'Editar '+sheetFields[key][0].toLowerCase())+'</section>').join('')+'</div></details>';
}

import { requireThat } from './domain.mjs';

export function calendarText(value) {
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu,'')
    .replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
}
export function calendarDate(value) {
  const date=new Date(value);
  requireThat(Number.isFinite(date.getTime()),'Revisa la fecha del calendario.',409);
  return date.toISOString().slice(0,19).replace(/[-:]/g,'')+'Z';
}
function folded(line) {
  const lines=[];let current='',bytes=0;
  // RFC5545: at most75 octets per physical line, without splitting a UTF-8 code point.
  for(const character of line) {
    const length=Buffer.byteLength(character);
    if(bytes+length>75){lines.push(current);current=' ';bytes=1;}
    current+=character;bytes+=length;
  }
  lines.push(current);return lines.join('\r\n');
}
export function calendarDocument(product,events) {
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Lumina Digital//'+product+'//ES','CALSCALE:GREGORIAN',
    ...events,'END:VCALENDAR'].map(folded).join('\r\n')+'\r\n';
}

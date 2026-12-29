import { useEffect, useState, type ImgHTMLAttributes, type ReactNode } from 'react';
export function ProductImage({src,alt,fallback,...props}:Omit<ImgHTMLAttributes<HTMLImageElement>,'src'|'alt'|'onError'>&{src?:string;alt:string;fallback?:ReactNode}) {
 const [failed,setFailed]=useState(!src);
 useEffect(()=>setFailed(!src),[src]);
 return failed ? <span role="img" aria-label={`${alt}: image unavailable`} className="text-xs text-muted">{fallback ?? 'Image unavailable'}</span> : <img {...props} src={src} alt={alt} onError={()=>setFailed(true)}/>;
}

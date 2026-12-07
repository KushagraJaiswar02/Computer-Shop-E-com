import { useEffect, useState, type ImgHTMLAttributes } from 'react';
export function ProductImage({src,alt,...props}:Omit<ImgHTMLAttributes<HTMLImageElement>,'src'|'alt'|'onError'>&{src?:string;alt:string}) {
 const [failed,setFailed]=useState(!src);
 useEffect(()=>setFailed(!src),[src]);
 return failed ? <span role="img" aria-label={`${alt}: image unavailable`} className="text-xs text-muted">Image unavailable</span> : <img {...props} src={src} alt={alt} onError={()=>setFailed(true)}/>;
}

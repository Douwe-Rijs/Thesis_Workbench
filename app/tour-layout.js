const GAP = 14;
const MARGIN = 12;
const finite = (value, fallback=0) => Number.isFinite(Number(value))?Number(value):fallback;

export function intersectRects(first, second) {
  if(!first||!second)return null;
  const left=Math.max(finite(first.left),finite(second.left));
  const top=Math.max(finite(first.top),finite(second.top));
  const right=Math.min(finite(first.right,first.left+first.width),finite(second.right,second.left+second.width));
  const bottom=Math.min(finite(first.bottom,first.top+first.height),finite(second.bottom,second.top+second.height));
  return right>left&&bottom>top?{left,top,right,bottom,width:right-left,height:bottom-top}:null;
}

/** Keep an instruction card inside the visual viewport, including short screens. */
export function placeTourCard(target, viewport, size) {
  const originX=finite(viewport.left),originY=finite(viewport.top);
  const availableWidth=Math.max(1,finite(viewport.width,320)-MARGIN*2);
  const availableHeight=Math.max(1,finite(viewport.height,600)-MARGIN*2);
  const width=Math.min(Math.max(1,finite(size.width,360)),availableWidth);
  const height=Math.min(Math.max(1,finite(size.height,360)),availableHeight);
  const leftBound=originX+Math.min(MARGIN,finite(viewport.width)/2);
  const topBound=originY+Math.min(MARGIN,finite(viewport.height)/2);
  const rightBound=originX+finite(viewport.width)-MARGIN;
  const bottomBound=originY+finite(viewport.height)-MARGIN;
  const clamp=(value,min,max)=>Math.min(Math.max(value,min),Math.max(min,max));
  const centered={left:originX+(finite(viewport.width)-width)/2,top:originY+(finite(viewport.height)-height)/2};
  const fit=point=>point.left>=leftBound&&point.top>=topBound&&point.left+width<=rightBound&&point.top+height<=bottomBound;
  let chosen=centered,side='center';
  if(target) {
    const middleY=clamp(target.top+(target.height-height)/2,topBound,bottomBound-height);
    const middleX=clamp(target.left+(target.width-width)/2,leftBound,rightBound-width);
    const candidates=finite(viewport.width)<760
      ?[['below',{left:middleX,top:target.bottom+GAP}],['above',{left:middleX,top:target.top-height-GAP}]]
      :[['right',{left:target.right+GAP,top:middleY}],['left',{left:target.left-width-GAP,top:middleY}],
        ['below',{left:middleX,top:target.bottom+GAP}],['above',{left:middleX,top:target.top-height-GAP}]];
    const match=candidates.find(([,point])=>fit(point));
    if(match){[side,chosen]=match;}
    else {side='docked';chosen={left:rightBound-width,top:bottomBound-height};}
  }
  return {left:clamp(chosen.left,leftBound,rightBound-width),top:clamp(chosen.top,topBound,bottomBound-height),width,height,side};
}

export function spotlightPath(viewport, target, radius=8) {
  const width=finite(viewport.width),height=finite(viewport.height);
  const outer=`M0 0H${width}V${height}H0Z`;
  if(!target)return outer;
  const left=Math.max(0,finite(target.left)-5),top=Math.max(0,finite(target.top)-5);
  const right=Math.min(width,finite(target.right)+5),bottom=Math.min(height,finite(target.bottom)+5);
  if(right<=left||bottom<=top)return outer;
  const corner=Math.min(radius,(right-left)/2,(bottom-top)/2);
  return `${outer} M${left+corner} ${top}H${right-corner}Q${right} ${top} ${right} ${top+corner}V${bottom-corner}Q${right} ${bottom} ${right-corner} ${bottom}H${left+corner}Q${left} ${bottom} ${left} ${bottom-corner}V${top+corner}Q${left} ${top} ${left+corner} ${top}Z`;
}

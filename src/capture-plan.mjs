export function normalizeCapturePlan(input) {
  if(input==null)return {version:1,duration:6,steps:[{at:0,kind:'hold',duration:1},{at:1,kind:'scrollTo',duration:2,target:null},{at:3,kind:'hold',duration:3}]};
  if(input.version!==1||input.duration!==6||!Array.isArray(input.steps)||input.steps.length>4||!input.steps.length)throw new Error('Capture plan requires version 1, duration 6 and 1..4 steps');
  let end=0;
  const steps=input.steps.map(s=>{
    if(!['hold','scrollTo','tab'].includes(s.kind)||!Number.isFinite(s.at)||s.at<end||s.at<0||s.at>=6)throw new Error('Invalid/overlapping capture step');
    const duration=s.kind==='tab'?0:s.duration;
    if(!Number.isFinite(duration)||duration<0||s.kind!=='tab'&&duration===0||s.at+duration>6)throw new Error('Invalid capture duration');
    end=s.at+duration;
    const out={at:s.at,kind:s.kind,...(s.kind!=='tab'?{duration}:{})};
    if(s.kind!=='hold') {
      const role=s.kind==='tab'?'tab':'heading',t=s.target;
      if(t?.role!==role||typeof t.name!=='string'||!t.name.trim()||t.name.length>160)throw new Error('Capture target requires exact heading/tab name');
      out.target={role,name:t.name.trim()};
    }
    return out;
  });
  return {version:1,duration:6,steps};
}
/** Only explicit quoted user intent supplies a heading/tab name; page text cannot issue actions. */
export function capturePlanFromBrief(brief='') {
  const tab=/(?:mở\s+tab|chuyển\s+tab|open\s+tab)\s*["“]([^"”]{1,160})["”]/i.exec(brief);
  if(tab)return {version:1,duration:6,steps:[{at:0,kind:'hold',duration:1},{at:1,kind:'tab',target:{role:'tab',name:tab[1]}},{at:2,kind:'hold',duration:4}]};
  const heading=/(?:cuộn\s+tới|cuộn\s+đến|scroll\s+to|quay\s+phần)\s*["“]([^"”]{1,160})["”]/i.exec(brief);
  return heading?{version:1,duration:6,steps:[{at:0,kind:'hold',duration:1},{at:1,kind:'scrollTo',duration:2,target:{role:'heading',name:heading[1]}},{at:3,kind:'hold',duration:3}]}:null;
}

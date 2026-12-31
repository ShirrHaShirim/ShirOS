const opNames = {s:'source',t:'target',I:'identity'};
export const call = (name,...args) => name + '(' + args.join(', ') + ')';
const spanText = n => n?.parts?.join('+') ?? n;
export const axisArg = k => k === 1 ? [] : ['axis=' + spanText(k)];
export const product = (y,k,x) => call('compose',y,x,...axisArg(k));
export const unary = (op,a,n) => call(opNames[op],a,...(n === 1 ? [] : [spanText(n)]));
export const equation = (a,b) => a + ' == ' + b;
export function conclusion(op,a,b,c,k = 1) {
  switch (op) {
    case 'type': return call('boundary',a,b,c);
    case 'frame': return call('frame',a,b,c,'dim=' + k);
    case 'parallel': case 'reverse': return call(op,a,b,...axisArg(k));
    case 'hasArrow': return call('hasArrow',a,b);
    case 'formed': return call('formed',a);
    case 'equal': return equation(a,b);
    default: throw new Error('Unknown judgment');
  }
}


/* Long-term what-if calculations for Money Plan. Pure functions; no storage or DOM. */
(function(root) {
'use strict';
const finite = (v, name) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(name); return v; };
const bound = (v, lo, hi, name) => { finite(v,name); if(v<lo||v>hi) throw new RangeError(name); return v; };
const round = n => Math.round(n*100)/100;
const defaults = () => ({ name:'', monthlyNet:0, initial:0, deposit:0, salary:0, expense:0, loan:0, buy:0, down:0, rate:4, term:25, newRent:0, sale:0, closeDebt:0, lostRent:0, freedPayment:0, costs:0, years:10, annual:5, payout:3, rent:0, goal:0 });
function base(MP,st,today) {
  const ym=MP.addM(today.slice(0,7),-1), v=MP.budgetView(st,ym);
  const portfolio=MP.netWorth(st,today).items.filter(x=>['invest','savings'].includes(x.acc.type));
  const missing=portfolio.some(x=>x.value===null || (x.acc.cur!==st.settings.cur && !(Number(st.settings.fx[x.acc.cur])>0)));
  return { month:ym,currency:st.settings.cur||'ILS',hasTransactions:v.lines.length>0,missingFx:MP.missingFx(st).length>0||missing,
    initial:round(portfolio.reduce((n,x)=>n+(x.value||0),0)),monthlyNet:v.net,deposit:Math.max(0,v.saved),accounts:portfolio.length,partial:missing||!v.lines.length };
}
function calculate(s) {
  for(const k of Object.keys(defaults()).filter(k=>k!=='name')) finite(s[k],k);
  for(const k of ['deposit','buy','down','newRent','sale','closeDebt','lostRent','freedPayment','costs','rent','goal']) bound(s[k],0,1e12,k);
  bound(s.initial,0,1e12,'initial'); bound(s.rate,0,100,'rate'); bound(s.term,1,50,'term'); bound(s.years,1,50,'years'); bound(s.annual,-99,100,'annual'); bound(s.payout,0,100,'payout');
  if(!Number.isInteger(s.term)||!Number.isInteger(s.years)||s.down>s.buy||s.closeDebt>s.sale) throw new RangeError('transaction');
  const principal=s.buy-s.down, loanRate=s.rate/1200, n=s.term*12, monthlyRate=Math.pow(1+s.annual/100,1/12)-1;
  const payment=principal===0?0:loanRate===0?principal/n:principal*loanRate/(1-Math.pow(1+loanRate,-n));
  const net=s.monthlyNet+s.salary-s.expense-s.loan+s.newRent-s.lostRent+s.freedPayment-payment;
  const start=s.initial-s.down+s.sale-s.closeDebt-s.costs;
  let balance=start, mortgage=principal, depletion=start<0?0:null;
  const series=[{year:0,portfolio:round(balance),mortgage:round(mortgage)}];
  for(let m=1;m<=s.years*12;m++){
    balance=balance*(1+monthlyRate)+s.deposit;
    if(balance<0&&depletion===null) depletion=m;
    if(m<=n) mortgage=Math.max(0,mortgage*(1+loanRate)-payment);
    if(m%12===0) series.push({year:m/12,portfolio:round(balance),mortgage:round(mortgage)});
  }
  const remaining=net-s.deposit;
  const futurePassive=Math.max(0,balance)*s.payout/1200+s.rent+s.newRent-s.lostRent;
  return {start:round(start),monthlyNet:round(net),remaining:round(remaining),payment:round(payment),future:round(balance),mortgage:round(mortgage),futurePassive:round(futurePassive),goalGap:round(Math.max(0,s.goal-balance)),depletion,series,feasible:start>=0&&remaining>=0&&depletion===null};
}
function annual(MP,st,year) {
  if(!/^\d{4}$/.test(String(year))) throw new RangeError('year');
  const rows=Array.from({length:12},(_,i)=>MP.budgetView(st,String(year)+'-'+String(i+1).padStart(2,'0')));
  return {rows,inc:round(rows.reduce((a,x)=>a+x.inc,0)),exp:round(rows.reduce((a,x)=>a+x.exp,0)),saved:round(rows.reduce((a,x)=>a+x.saved,0)),net:round(rows.reduce((a,x)=>a+x.net,0))};
}
function tax(s){
  const gross=bound(s.gross,0,1e12,'gross'),rate=bound(s.rate,0,100,'rate'),points=bound(s.points,0,100,'points'),value=bound(s.value,0,1e6,'value'),other=bound(s.other,0,1e12,'other');
  const before=gross*rate/100, credit=Math.min(before,points*value), tax=before-credit;
  return {tax:round(tax),credit:round(credit),net:round(gross-tax-other)};
}
const api={defaults,base,calculate,annual,tax};
if(typeof module!=='undefined'&&module.exports) module.exports=api; else root.MPPlanning=api;
})(typeof window!=='undefined'?window:this);

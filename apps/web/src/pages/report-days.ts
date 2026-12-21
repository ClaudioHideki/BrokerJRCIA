import type { BrokerOverview } from '@jrc/contracts';

export type ReportFilter = {from:string; to:string; state:'all'|'issues'|'failed'|'uncertain'};
export function reportDays(days:BrokerOverview['daily'], filters:ReportFilter) {
  const {from,to,state}=filters;
  const daily=days.filter(day=>{
    if ((from && day.date<from)||(to && day.date>to)) return false;
    if(state==='issues') return day.failed>0 || day.unknown>0;
    if(state==='failed') return day.failed>0;
    if(state==='uncertain') return day.unknown>0;
    return true;
  });
  const messages={incoming:0,outgoing:0,delivered:0,failed:0,unknown:0};
  for(const row of daily){
    messages.incoming+=row.incoming;
    messages.outgoing+=row.outgoing;
    messages.delivered+=row.delivered;
    messages.failed+=row.failed;
    messages.unknown+=row.unknown;
  }
  return {daily,messages};
}

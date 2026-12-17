type DispatchOrder = { branchId: string; day: string; truck?: 'main' | 'contractor' | 'van'; cheetah?: boolean; jerHold?: boolean; loaded?: boolean; delivered?: boolean; status?: string };
export function belongsToDispatch(o: DispatchOrder, branchId: string, day: string, truck: 'main' | 'contractor' | 'van'): boolean {
  return o.branchId === branchId && o.day === day && (o.truck ?? 'main') === truck && !o.cheetah && !o.jerHold;
}
export function canChangeLoading(o: DispatchOrder, branchId: string, day: string, truck: 'main' | 'contractor' | 'van'): boolean {
  return belongsToDispatch(o, branchId, day, truck) && !o.status && !o.delivered;
}

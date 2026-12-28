// One extra hour for one shop. Sales are the district average per shop (web/public/data/owner.json).
export const LOW = 0.67; // the weakest tenth of districts in 2024, see eval/backtest.py
export const COST = { food: 0.4, wage: 10320, staff: 1, power: 5000 };

export function extraHour(books, low = false) {
  const walkIn = books.nightHour * (low ? LOW : 1);
  const booked = books.bookings * books.ticket;
  const sales = walkIn + booked;
  const costs = sales * COST.food + COST.wage * COST.staff + COST.power;
  return { walkIn: Math.round(walkIn), booked, costs: Math.round(costs), left: Math.round(sales - costs) };
}

import type { OwnedVehicle } from '../protocol.ts';

/** Vehicles for sale at the dealer (Wheels app). Prices in rupees. */
export interface VehicleSpec {
  kind: OwnedVehicle['kind'];
  name: string;
  price: number;
  tank: number;
  /** km per litre */
  mileage: number;
  /** Top speed in m/s */
  top: number;
  desc: string;
}

export const VEHICLE_SPECS: Record<OwnedVehicle['kind'], VehicleSpec> = {
  scooter: { kind: 'scooter', name: 'Used scooter (110cc)', price: 28000, tank: 5, mileage: 45, top: 17, desc: 'Second-hand, third owner, runs like a dream. Mostly.' },
  hatch: { kind: 'hatch', name: 'Hatchback', price: 320000, tank: 32, mileage: 18, top: 30, desc: 'Small, frugal, fits into any Dadar gully.' },
  sedan: { kind: 'sedan', name: 'Sedan', price: 650000, tank: 40, mileage: 15, top: 36, desc: 'Comfortable for family trips to Lonavala.' },
  suv: { kind: 'suv', name: 'SUV', price: 1200000, tank: 50, mileage: 11, top: 38, desc: 'Big, tall and very Bandra.' },
};

export const PETROL_PRICE = 105;

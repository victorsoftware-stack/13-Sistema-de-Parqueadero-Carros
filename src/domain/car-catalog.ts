import type { VehicleType } from './types';

export interface PresetCarPhoto {
  id: string;
  url: string;
  vehicleType: VehicleType;
  labelEs: string;
  labelEn: string;
  defaultBrand: string;
  defaultModel: string;
  defaultColorEs: string;
  defaultColorEn: string;
}

export const PRESET_CAR_PHOTOS: PresetCarPhoto[] = [
  {
    id: 'suv-white',
    url: '/images/cars/car-suv-white.jpg',
    vehicleType: 'SUV',
    labelEs: 'SUV Blanca',
    labelEn: 'White SUV',
    defaultBrand: 'Toyota',
    defaultModel: 'RAV4 Hybrid',
    defaultColorEs: 'Blanco Perla',
    defaultColorEn: 'Pearl White',
  },
  {
    id: 'sedan-red',
    url: '/images/cars/car-sedan-red.jpg',
    vehicleType: 'SEDAN',
    labelEs: 'Sedán Rojo',
    labelEn: 'Red Sedan',
    defaultBrand: 'Mazda',
    defaultModel: '3 Grand Touring',
    defaultColorEs: 'Rojo Carmesí',
    defaultColorEn: 'Crimson Red',
  },
  {
    id: 'ev-blue',
    url: '/images/cars/car-ev-blue.jpg',
    vehicleType: 'EV',
    labelEs: 'Eléctrico IONIQ 5',
    labelEn: 'Electric IONIQ 5',
    defaultBrand: 'Hyundai',
    defaultModel: 'IONIQ 5',
    defaultColorEs: 'Gris Cibernético',
    defaultColorEn: 'Cyber Gray',
  },
  {
    id: 'pickup-black',
    url: '/images/cars/car-pickup-black.jpg',
    vehicleType: 'PICKUP',
    labelEs: 'Pickup Negra',
    labelEn: 'Black Pickup',
    defaultBrand: 'Ford',
    defaultModel: 'Ranger Wildtrak',
    defaultColorEs: 'Negro Obsidiana',
    defaultColorEn: 'Obsidian Black',
  },
  {
    id: 'hatchback-silver',
    url: '/images/cars/car-hatchback-silver.jpg',
    vehicleType: 'HATCHBACK',
    labelEs: 'Hatchback Plata',
    labelEn: 'Silver Hatchback',
    defaultBrand: 'Volkswagen',
    defaultModel: 'Golf TSI',
    defaultColorEs: 'Plata Metálico',
    defaultColorEn: 'Metallic Silver',
  },
  {
    id: 'coupe-gray',
    url: '/images/cars/car-coupe-gray.jpg',
    vehicleType: 'SEDAN',
    labelEs: 'Coupé Gris Nocturno',
    labelEn: 'Night Charcoal Coupe',
    defaultBrand: 'BMW',
    defaultModel: 'M340i',
    defaultColorEs: 'Gris Grafito',
    defaultColorEn: 'Charcoal Gray',
  },
];

export function getDefaultPhotoForVehicleType(type: VehicleType): string {
  const match = PRESET_CAR_PHOTOS.find((p) => p.vehicleType === type);
  return match ? match.url : PRESET_CAR_PHOTOS[0].url;
}

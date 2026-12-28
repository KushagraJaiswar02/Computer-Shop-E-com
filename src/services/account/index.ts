import { AccountServices } from './contracts';
import { authService } from './auth';
import { mockOrdersService } from './mockOrders';
import { requestsService } from './requests';
import { mockAddressesService } from './mockAddresses';
import { mockBasketService } from './mockBasket';
import { mockCardsService } from './mockCards';

export const accountServices: AccountServices = {
  auth: authService,
  orders: mockOrdersService,
  requests: requestsService,
  addresses: mockAddressesService,
  cards: mockCardsService,
  basket: mockBasketService,
};

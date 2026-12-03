import { AccountServices } from './contracts';
import { authService } from './auth';
import { mockOrdersService } from './mockOrders';
import { mockRequestsService } from './mockRequests';
import { mockAddressesService } from './mockAddresses';
import { mockBasketService } from './mockBasket';
import { mockCardsService } from './mockCards';

export const accountServices: AccountServices = {
  auth: authService,
  orders: mockOrdersService,
  requests: mockRequestsService,
  addresses: mockAddressesService,
  cards: mockCardsService,
  basket: mockBasketService,
};

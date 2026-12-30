import { CustomerAddress, HardwareEnquiry, Order } from '../../types';

export interface AccountUser {
  id: string; name: string; email: string; isActive: boolean; emailVerified: boolean; role: 'customer' | 'admin';
  capabilities?: { adminPanel: true };
}
export interface LoginInput { email: string; password: string; code?: string; }
export interface RegisterInput extends LoginInput { name: string; }
export interface PasswordInput { currentPassword: string; newPassword: string; confirmPassword: string; }
export interface AccountBasket { wishlist: string[]; }
export type AccountOrderStatus = 'Placed' | 'Confirmed' | 'Shipped' | 'Delivered' | 'Cancelled';
export interface AccountOrder {
  id: string;
  userId: string;
  number: string;
  date: string;
  total: number;
  status: AccountOrderStatus;
  items: Order['items'];
  timeline: { status: AccountOrderStatus; at?: string }[];
  invoiceUrl?: string;
  isMock: boolean;
}
export type RequestInput = Omit<HardwareEnquiry, 'id' | 'createdAt' | 'status'>;
export interface ProductRequest {
  id: string;
  userId: string | null;
  createdAt: string;
  message: string;
  productName?: string;
  status: HardwareEnquiry['status'] | 'Received' | 'Searching' | 'Available' | 'Unavailable';
  isMock: boolean;
}
export type AddressInput = Omit<CustomerAddress, 'id'>;
// Display metadata only. Never accept a full card number, CVV, or payment credential.
export interface CardDetails { id: string; cardholder: string; network: string; last4: string; expiry: string; isDefault: boolean; }
export type CardDetailsInput = Omit<CardDetails, 'id'>;
export interface CardsService {
  list(): Promise<CardDetails[]>;
  add(input: CardDetailsInput): Promise<CardDetails>;
  update(id: string, input: CardDetailsInput): Promise<CardDetails>;
  delete(id: string): Promise<void>;
  setDefault(id: string): Promise<void>;
}
export interface AuthService {
  register(input: RegisterInput): Promise<AccountUser>;
  login(input: LoginInput): Promise<AccountUser>;
  logout(): Promise<void>;
  getCurrentUser(): Promise<AccountUser | null>;
  changePassword(input: PasswordInput): Promise<void>;
}
export interface OrdersService {
  listOrders(): Promise<AccountOrder[]>;
  getOrder(id: string): Promise<AccountOrder>;
  captureLocalOrder(order: Order): Promise<void>;
}
export interface RequestsService {
  listProductRequests(): Promise<ProductRequest[]>;
  submitProductRequest(input: RequestInput, requestId: string): Promise<{ id: string }>;
}
export interface AddressesService {
  list(): Promise<CustomerAddress[]>;
  add(input: AddressInput): Promise<CustomerAddress>;
  update(id: string, input: AddressInput): Promise<CustomerAddress>;
  delete(id: string): Promise<void>;
  setDefault(id: string): Promise<void>;
}
export interface BasketService {
  get(): Promise<AccountBasket>;
  mergeGuestIntoAccount(guest: AccountBasket, mergeToken: string): Promise<AccountBasket>;
  save(userId: string, basket: AccountBasket): Promise<void>;
}
export interface AccountServices { auth: AuthService; orders: OrdersService; requests: RequestsService; addresses: AddressesService; cards: CardsService; basket: BasketService; }

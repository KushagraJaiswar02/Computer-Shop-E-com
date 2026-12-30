import { CartProvider } from './features/cart/useCart';
import { BrandDocumentTitle } from './components/layout/BrandDocumentTitle';
import React, { lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { StoreProvider } from './context/StoreContext';
import { RouteContent } from './components/layout/RouteContent';
import { ResponsivePage, ResponsiveStoreLayout } from './components/layout/ResponsiveStoreLayout';

// Customer Pages
import { HomePage } from './pages/HomePage';
import { ShopPage } from './pages/ShopPage';
import { CategoryPage } from './pages/CategoryPage';
import { BrandPage } from './pages/BrandPage';
import { WishlistPage } from './pages/WishlistPage';
import { CartPage } from './pages/CartPage';
import { ComparePage } from './pages/ComparePage';
import { EnquiryPage } from './pages/EnquiryPage';
import { AboutPage } from './pages/AboutPage';
import { ContactPage } from './pages/ContactPage';
import { PoliciesPage } from './pages/PoliciesPage';
import { VerifyEmailPage, ForgotPasswordPage, AdminRecoveryPage } from './features/account/RecoveryScreens';
import { AccountPage } from './pages/AccountPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { AuthProvider } from './features/account/useAuth';
import { ProtectedAccountRoute, LegacyAuthRedirect } from './features/account/ProtectedAccountRoute';
import { AccountDashboard } from './features/account/AccountDashboard';
import { AccountDetails } from './features/account/AccountDetails';
import { AccountWishlist } from './features/account/AccountWishlist';
import { AccountOrders, AccountOrderDetail } from './features/checkout/Orders';
import { AccountRequests } from './features/account/AccountRequests';
import { AccountAddresses } from './features/account/AccountAddresses';
import { accountConfig } from './config/account';


function lazyPage<Key extends string>(load: () => Promise<Record<Key, React.ComponentType>>, name: Key) {
  return lazy(async () => ({ default: (await load())[name] }));
}
const ProductDetailPage = lazyPage(() => import('./pages/ProductDetailPage'), 'ProductDetailPage');
const CheckoutPage = lazyPage(() => import('./features/checkout/Checkout'), 'CheckoutPage');
const AdminGuard = lazyPage(() => import('./pages/admin/AdminGuard'), 'AdminGuard');
const AdminArchivePage = lazyPage(() => import('./pages/admin/AdminArchivePage'), 'AdminArchivePage');
const AdminHistoryPage = lazyPage(() => import('./pages/admin/AdminHistoryPage'), 'AdminHistoryPage');
const AdminLayout = lazyPage(() => import('./pages/admin/AdminLayout'), 'AdminLayout');
const AdminDashboardOverview = lazyPage(() => import('./pages/admin/AdminDashboardOverview'), 'AdminDashboardOverview');
const AdminHomepageBuilderPage = lazyPage(() => import('./pages/admin/AdminHomepageBuilderPage'), 'AdminHomepageBuilderPage');
const AdminProductsPage = lazyPage(() => import('./pages/admin/AdminProductsPage'), 'AdminProductsPage');
const AdminInventoryPage = lazyPage(() => import('./pages/admin/AdminInventoryPage'), 'AdminInventoryPage');
const AdminInventoryDetailPage = lazyPage(() => import('./pages/admin/AdminInventoryPage'), 'AdminInventoryDetailPage');
const AdminCategoriesBrandsPage = lazyPage(() => import('./pages/admin/AdminCategoriesBrandsPage'), 'AdminCategoriesBrandsPage');
const AdminOrdersPage = lazyPage(() => import('./pages/admin/AdminOrdersPage'), 'AdminOrdersPage');
const AdminCustomersPage = lazyPage(() => import('./pages/admin/AdminCustomersPage'), 'AdminCustomersPage');
const AdminPaymentsPage = lazyPage(() => import('./pages/admin/AdminPaymentsPage'), 'AdminPaymentsPage');
const AdminRefundsPage = lazyPage(() => import('./pages/admin/AdminPaymentsPage'), 'AdminRefundsPage');
const AdminPaymentExceptionsPage = lazyPage(() => import('./pages/admin/AdminPaymentsPage'), 'AdminPaymentExceptionsPage');
const AdminEnquiriesPage = lazyPage(() => import('./pages/admin/AdminEnquiriesPage'), 'AdminEnquiriesPage');
const AdminSettingsPage = lazyPage(() => import('./pages/admin/AdminSettingsPage'), 'AdminSettingsPage');
const GamingPage = lazyPage(() => import('./pages/GamingPage'), 'GamingPage');
const BrandsPage = lazyPage(() => import('./pages/BrandsPage'), 'BrandsPage');


export const App: React.FC = () => {
  return (
    <StoreProvider>
      <BrowserRouter>
        <AuthProvider><CartProvider>
          <BrandDocumentTitle />
          <Routes>
            {/* Customer Storefront Routes */}
            <Route element={<ResponsiveStoreLayout />}>
              <Route path="gaming" element={<GamingPage />} />
              <Route index element={<ResponsivePage screen="home" desktop={<HomePage />} />} />
              <Route path="shop" element={<ResponsivePage screen="shop" desktop={<ShopPage />} />} />
              <Route path="categories" element={<ResponsivePage screen="categories" desktop={<ShopPage />} />} />
              <Route path="category/:categoryId" element={<ResponsivePage screen="category" desktop={<CategoryPage />} />} />
              <Route path="category/:categoryId/:subcategoryId" element={<ResponsivePage screen="category" desktop={<CategoryPage />} />} />
              <Route path="brand/:brandId" element={<ResponsivePage screen="brand" desktop={<BrandPage />} />} />
              <Route path="brand/:brandId/:seriesId" element={<ResponsivePage screen="brand" desktop={<BrandPage />} />} />
              <Route path="brands" element={<ResponsivePage screen="brands" desktop={<BrandsPage />} />} />
              <Route path="brands/:brandSlug" element={<ResponsivePage screen="brand" desktop={<BrandPage />} />} />
              <Route path="product/:slug?" element={<ResponsivePage screen="product" desktop={<ProductDetailPage />} />} />
              <Route path="wishlist" element={<ResponsivePage screen="wishlist" desktop={<WishlistPage />} />} />
              <Route path="cart" element={<ResponsivePage screen="cart" desktop={<CartPage />} />} />
              <Route path="compare" element={<ResponsivePage screen="compare" desktop={<ComparePage />} />} />
              <Route path="search" element={<ResponsivePage screen="search" desktop={<ShopPage />} />} />
              <Route path="enquiry" element={<EnquiryPage />} />
              <Route path="about" element={<AboutPage />} />
              <Route path="contact" element={<ContactPage />} />
              <Route path="policies" element={<PoliciesPage />} />
              <Route path="login" element={<ResponsivePage screen="login" desktop={<LoginPage />} />} />
              <Route path="register" element={<ResponsivePage screen="register" desktop={<RegisterPage />} />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
              <Route path="admin-recovery" element={<AdminRecoveryPage />} />
              <Route element={<ProtectedAccountRoute />}>
                <Route path="verify-email" element={<VerifyEmailPage />} />
                <Route path="checkout" element={<CheckoutPage />} />
                <Route path="order-confirmation/:orderId" element={<AccountOrderDetail />} />
                <Route path="account" element={<ResponsivePage screen="account" desktop={<AccountPage />} />}>
                  <Route index element={<AccountDashboard />} />
                  <Route path="details" element={<AccountDetails />} />
                  <Route path="profile" element={<Navigate to="/account/details" replace />} />
                  <Route path="orders" element={<AccountOrders />} />
                  <Route path="orders/:id" element={<AccountOrderDetail />} />
                  <Route path="requests" element={<AccountRequests />} />
                  <Route path="wishlist" element={<AccountWishlist />} />
                  {accountConfig.SHOW_ADDRESSES && <Route path="addresses" element={<AccountAddresses />} />}
                  <Route path="*" element={<NotFoundPage account />} />
                </Route>
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {/* Legacy authentication links */}
            <Route path="auth/login" element={<LegacyAuthRedirect to="/login" />} />
            <Route path="auth/register" element={<LegacyAuthRedirect to="/register" />} />

            {/* Admin Dashboard Routes */}
            <Route element={<RouteContent loading="Loading admin…"><AdminGuard /></RouteContent>}>
            <Route path="admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboardOverview />} />
              <Route path="homepage-builder" element={<AdminHomepageBuilderPage key="homepage" />} />
              <Route path="banners" element={<AdminHomepageBuilderPage key="banners" />} />
              <Route path="featured" element={<AdminHomepageBuilderPage key="featured" />} />
              <Route path="deals" element={<AdminHomepageBuilderPage key="deals" />} />
              <Route path="announcement" element={<AdminHomepageBuilderPage key="announcement" />} />
              <Route path="products" element={<AdminProductsPage />} />
              <Route path="inventory" element={<AdminInventoryPage />} />
              <Route path="inventory/:id" element={<AdminInventoryDetailPage />} />
              <Route path="categories" element={<AdminCategoriesBrandsPage />} />
              <Route path="brands" element={<AdminCategoriesBrandsPage />} />
              <Route path="orders" element={<AdminOrdersPage />} />
              <Route path="customers" element={<AdminCustomersPage />} />
              <Route path="payments" element={<AdminPaymentsPage />} />
              <Route path="refunds" element={<AdminRefundsPage />} />
              <Route path="payment-exceptions" element={<AdminPaymentExceptionsPage />} />
              <Route path="enquiries" element={<AdminEnquiriesPage />} />
              <Route path="settings" element={<AdminSettingsPage />} />
              <Route path="history" element={<AdminHistoryPage />} />
              <Route path="archive" element={<AdminArchivePage />} />
            </Route>
            </Route>
          </Routes>
        </CartProvider></AuthProvider>
      </BrowserRouter>
    </StoreProvider>
  );
};

export default App;

import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Component, DestroyRef, HostListener, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AdminApiService,
  AdminCategory,
  AdminNotification,
  AdminOrder,
  AdminOrderDetail,
  PaymentEntry,
  Product,
  Retailer,
  RetailerDue,
} from '../core/admin-api.service';
import { AuthService } from '../core/auth.service';
import { forkJoin, Observable, of, timer } from 'rxjs';

type Section = 'overview' | 'portfolio' | 'orders' | 'products' | 'categories' | 'retailers' | 'payments' | 'announcements';
type Modal = 'order' | 'product' | 'category' | 'retailer' | 'collect' | null;
interface ChartPoint { label: string; value: number; }
interface ProductGroup { categoryName: string; products: Product[]; }

const NEXT_STATUS: Record<string, string> = {
  PLACED: 'CONFIRMED',
  CONFIRMED: 'PROCESSING',
  PROCESSING: 'READY_FOR_DISPATCH',
  READY_FOR_DISPATCH: 'DISPATCHED',
  DISPATCHED: 'DELIVERED',
};

const UNITS = [
  { id: 1, name: 'Kilogram', symbol: 'kg' },
  { id: 2, name: 'Bag', symbol: 'bag' },
  { id: 3, name: 'Piece', symbol: 'pc' },
  { id: 4, name: 'Packet', symbol: 'pkt' },
  { id: 5, name: 'Litre', symbol: 'L' },
  { id: 6, name: 'Metric Tonne', symbol: 'ton' },
];

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin.component.html',
})
export class AdminComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private notificationAudioContext: AudioContext | null = null;
  private readonly notificationIds = new Set<number>();
  private notificationSnapshotLoaded = false;
  greetingSlide = 0;
  private greetingTimer: ReturnType<typeof setInterval> | null = null;

  readonly greetingSlides: Array<{
    eyebrow: string;
    title: string;
    highlight: string;
    description: string;
    actionLabel: string;
    actionSection: Section;
    icon: string;
  }> = [
    {
      eyebrow: 'Administration',
      title: 'Good day',
      highlight: 'manage every order',
      description: 'Review fulfilment, update order status, and keep payments moving.',
      actionLabel: 'Manage orders',
      actionSection: 'orders',
      icon: '▤',
    },
    {
      eyebrow: 'Catalog',
      title: 'Keep products ready',
      highlight: 'for every retailer',
      description: 'Manage categories, pricing, stock information, and product images.',
      actionLabel: 'Manage products',
      actionSection: 'products',
      icon: '▦',
    },
    {
      eyebrow: 'Customer accounts',
      title: 'Grow your retailer',
      highlight: 'network with clarity',
      description: 'Onboard businesses, review account profiles, and follow customer activity.',
      actionLabel: 'Manage retailers',
      actionSection: 'retailers',
      icon: '♙',
    },
    {
      eyebrow: 'Accounts receivable',
      title: 'Stay ahead of',
      highlight: 'payments and dues',
      description: 'Review collections, payment history, and outstanding retailer balances.',
      actionLabel: 'View payments',
      actionSection: 'payments',
      icon: '₹',
    },
  ];

  readonly units = UNITS;
  readonly navigation: Array<{ id: Section; label: string; icon: string }> = [
    { id: 'overview', label: 'Overview', icon: '⌂' },
    { id: 'portfolio', label: 'Portfolio', icon: '▥' },
    { id: 'orders', label: 'Orders', icon: '▤' },
    { id: 'products', label: 'Products', icon: '▦' },
    { id: 'categories', label: 'Category', icon: '▧' },
    { id: 'retailers', label: 'Retailers', icon: '♙' },
    { id: 'payments', label: 'Payments', icon: '₹' },
    { id: 'announcements', label: 'Announcements', icon: '◉' },
  ];

  section: Section = 'overview';
  modal: Modal = null;
  mobileNavOpen = false;
  notificationsOpen = false;
  notificationsLoading = false;
  notificationError = '';
  notificationActionId: number | null = null;
  markingAllNotifications = false;
  notifications: AdminNotification[] = [];
  notificationTotal = 0;
  unreadNotificationCount = 0;
  announcementBusy = false;
  announcementError = '';
  announcementForm = { title: '', body: '' };
  busy = false;
  loading = false;
  error = '';
  notice = '';
  modalError = '';
  search = '';
  statusFilter = 'ALL';
  productCategoryFilter = 'ALL';
  productView: 'list' | 'grid' = 'list';
  paymentStatusFilter = 'ALL';
  paymentMode: 'history' | 'dues' = 'history';
  paymentEntryType = 'ALL';
  retailerFilterId: number | null = null;
  fromDate = '';
  toDate = '';

  orders: AdminOrder[] = [];
  portfolioOrders: AdminOrder[] = [];
  products: Product[] = [];
  retailers: Retailer[] = [];
  payments: PaymentEntry[] = [];
  dues: RetailerDue[] = [];
  categories: Array<{ id: number; name: string }> = [];
  adminCategories: AdminCategory[] = [];
  orderDetail: AdminOrderDetail | null = null;
  selectedRetailerDue: RetailerDue | null = null;
  selectedOrder: AdminOrder | null = null;
  selectedDue: RetailerDue | null = null;
  editingProductId: number | null = null;
  editingCategoryId: number | null = null;
  editingRetailerId: number | null = null;
  selectedImage: File | null = null;

  orderRemarks = '';
  orderPaymentAmount: number | null = null;
  productForm = this.emptyProductForm();
  categoryForm = { name: '', parentId: 0, description: '' };
  retailerForm = {
    businessName: '',
    mobileNumber: '',
    contactName: '',
    villageCity: '',
    district: '',
    addressLine1: '',
    password: '',
  };
  collectionForm = this.emptyCollectionForm();

  get displayName(): string {
    return this.auth.session?.user?.fullName || 'Administrator';
  }

  get filteredOrders(): AdminOrder[] {
    const query = this.search.trim().toLowerCase();
    return this.orders.filter((order) => {
      const searchable = [
        order.orderNumber,
        order.retailerName,
        order.retailerMobile,
        order.orderStatus,
        order.paymentStatus,
        String(order.grandTotal),
        order.placedAt ?? '',
        order.city ?? '',
      ].join(' ').toLowerCase();
      return (!query || searchable.includes(query)) &&
        (this.statusFilter === 'ALL' || order.orderStatus === this.statusFilter) &&
        (this.paymentStatusFilter === 'ALL' || order.paymentStatus === this.paymentStatusFilter);
    });
  }

  get filteredProducts(): Product[] {
    const query = this.search.trim().toLowerCase();
    return this.products.filter((product) =>
      [product.productName, product.brandName ?? '', this.productCategoryName(product)]
        .join(' ')
        .toLowerCase()
        .includes(query) &&
      (this.productCategoryFilter === 'ALL' ||
        this.productCategoryName(product) === this.productCategoryFilter),
    );
  }

  get productGroups(): ProductGroup[] {
    const groups = new Map<string, Product[]>();
    for (const product of this.filteredProducts) {
      const categoryName = this.productCategoryName(product);
      const group = groups.get(categoryName) ?? [];
      group.push(product);
      groups.set(categoryName, group);
    }
    return [...groups.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([categoryName, products]) => ({ categoryName, products }));
  }

  get hasUncategorizedProducts(): boolean {
    return this.products.some((product) =>
      !product.categoryName?.trim() &&
      !this.categories.some((category) => category.id === product.categoryId),
    );
  }

  get filteredRetailers(): Retailer[] {
    const query = this.search.trim().toLowerCase();
    return this.retailers.filter((retailer) =>
      [retailer.businessName, retailer.contactName, retailer.mobileNumber, retailer.villageCity, retailer.district]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }

  get categoryParentOptions(): AdminCategory[] {
    if (this.editingCategoryId === null) return this.adminCategories;
    const excludedIds = new Set<number>([this.editingCategoryId]);
    let foundNewDescendant = true;
    while (foundNewDescendant) {
      foundNewDescendant = false;
      for (const category of this.adminCategories) {
        if (!excludedIds.has(category.id) && excludedIds.has(category.parentId)) {
          excludedIds.add(category.id);
          foundNewDescendant = true;
        }
      }
    }
    return this.adminCategories.filter((category) => !excludedIds.has(category.id));
  }

  get totalOutstanding(): number {
    return this.dues.reduce((total, due) => total + due.outstandingDue, 0);
  }

  get totalSales(): number {
    return this.portfolioOrders.reduce((total, order) => total + order.grandTotal, 0);
  }

  get filteredPayments(): PaymentEntry[] {
    return this.paymentEntryType === 'ALL'
      ? this.payments
      : this.payments.filter((payment) => payment.entryType === this.paymentEntryType);
  }

  get dailyOrderPoints(): ChartPoint[] {
    return this.dailyPortfolioPoints(true);
  }

  get dailySalesPoints(): ChartPoint[] {
    return this.dailyPortfolioPoints(false);
  }

  get monthlySalesPoints(): ChartPoint[] {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, index) =>
      new Date(now.getFullYear(), now.getMonth() - 5 + index, 1),
    );
    return months.map((month) => ({
      label: new Intl.DateTimeFormat('en', { month: 'short', year: '2-digit' }).format(month),
      value: this.portfolioOrders.reduce((total, order) => {
        const placed = order.placedAt ? new Date(order.placedAt) : null;
        return placed && placed.getFullYear() === month.getFullYear() &&
          placed.getMonth() === month.getMonth() ? total + order.grandTotal : total;
      }, 0),
    }));
  }

  get orderStatuses(): string[] {
    return [...new Set(this.orders.map((order) => order.orderStatus).filter(Boolean))].sort();
  }

  get paymentStatuses(): string[] {
    return [...new Set(this.orders.map((order) => order.paymentStatus).filter(Boolean))].sort();
  }

  ngOnInit(): void {
    this.loadNotifications();
    this.startGreetingCarousel();
    this.destroyRef.onDestroy(() => {
      this.stopGreetingCarousel();
      if (this.notificationAudioContext && this.notificationAudioContext.state !== 'closed') {
        void this.notificationAudioContext.close();
      }
    });
    timer(10_000, 10_000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.pollNotifications());
  }

  navigate(section: Section): void {
    this.section = section;
    this.search = '';
    this.error = '';
    this.notice = '';
    this.mobileNavOpen = false;
    if (section === 'portfolio') this.loadPortfolio();
    if (section === 'orders') this.loadOrders();
    if (section === 'products') this.loadProducts();
    if (section === 'categories') this.loadAdminCategories();
    if (section === 'retailers') this.loadRetailers();
    if (section === 'payments') this.loadPayments();
  }

  showGreetingSlide(index: number): void {
    this.greetingSlide = (index + this.greetingSlides.length) % this.greetingSlides.length;
    this.restartGreetingCarousel();
  }

  nextGreetingSlide(): void {
    this.showGreetingSlide(this.greetingSlide + 1);
  }

  previousGreetingSlide(): void {
    this.showGreetingSlide(this.greetingSlide - 1);
  }

  startGreetingCarousel(): void {
    this.stopGreetingCarousel();
    this.greetingTimer = setInterval(() => {
      this.greetingSlide = (this.greetingSlide + 1) % this.greetingSlides.length;
    }, 6000);
  }

  stopGreetingCarousel(): void {
    if (this.greetingTimer) {
      clearInterval(this.greetingTimer);
      this.greetingTimer = null;
    }
  }

  private restartGreetingCarousel(): void {
    this.startGreetingCarousel();
  }

  toggleNotifications(): void {
    this.notificationsOpen = !this.notificationsOpen;
    if (this.notificationsOpen) this.loadNotifications();
  }

  loadNotifications(reset = true): void {
    if (this.notificationsLoading) return;
    const offset = reset ? 0 : this.notifications.length;
    this.notificationsLoading = true;
    this.notificationError = '';
    this.api.notifications(20, offset).subscribe({
      next: (page) => {
        const hasNewNotifications = reset && this.hasUnseenNotifications(page.items);
        this.rememberNotifications(page.items);
        this.notifications = reset ? page.items : [...this.notifications, ...page.items];
        this.notificationTotal = page.total;
        this.unreadNotificationCount = page.unreadCount;
        this.notificationsLoading = false;
        if (hasNewNotifications) this.playNotificationSound();
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => {
        this.notificationError = this.errorMessage(error);
        this.notificationsLoading = false;
        this.changeDetector.markForCheck();
      },
    });
  }

  @HostListener('document:click')
  unlockNotificationSound(): void {
    if (typeof window === 'undefined' || !window.AudioContext) return;
    if (!this.notificationAudioContext) this.notificationAudioContext = new window.AudioContext();
    if (this.notificationAudioContext.state === 'suspended') {
      void this.notificationAudioContext.resume().catch((error: unknown) => {
        this.notificationError = this.errorMessage(error);
        this.changeDetector.markForCheck();
      });
    }
  }

  private pollNotifications(): void {
    if (this.notificationsLoading) return;
    this.notificationsLoading = true;
    this.api.notifications(20, 0).subscribe({
      next: (page) => {
        const hasNewNotifications = this.hasUnseenNotifications(page.items);
        this.rememberNotifications(page.items);
        const latestIds = new Set(page.items.map((notification) => notification.id));
        this.notifications = [
          ...page.items,
          ...this.notifications.filter((notification) => !latestIds.has(notification.id)),
        ];
        this.notificationTotal = page.total;
        this.unreadNotificationCount = page.unreadCount;
        this.notificationsLoading = false;
        if (hasNewNotifications) this.playNotificationSound();
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => {
        this.notificationError = this.errorMessage(error);
        this.notificationsLoading = false;
        this.changeDetector.markForCheck();
      },
    });
  }

  private hasUnseenNotifications(notifications: AdminNotification[]): boolean {
    return this.notificationSnapshotLoaded &&
      notifications.some((notification) => !this.notificationIds.has(notification.id));
  }

  private rememberNotifications(notifications: AdminNotification[]): void {
    for (const notification of notifications) this.notificationIds.add(notification.id);
    this.notificationSnapshotLoaded = true;
  }

  private playNotificationSound(): void {
    const context = this.notificationAudioContext;
    if (!context) return;
    if (context.state !== 'running') {
      void context.resume().then(() => this.playNotificationSound()).catch((error: unknown) => {
        this.notificationError = this.errorMessage(error);
        this.changeDetector.markForCheck();
      });
      return;
    }

    const startTime = context.currentTime;
    [880, 1174.66].forEach((frequency, index) => {
      const start = startTime + index * 0.16;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.15);
    });
  }

  openNotification(notification: AdminNotification): void {
    if (!notification.read) {
      this.notificationActionId = notification.id;
      this.api.markNotificationRead(notification.id).subscribe({
        next: () => {
          this.notifications = this.notifications.map((item) =>
            item.id === notification.id ? { ...item, read: true, readAt: new Date().toISOString() } : item,
          );
          this.unreadNotificationCount = Math.max(0, this.unreadNotificationCount - 1);
          this.notificationActionId = null;
          this.changeDetector.markForCheck();
        },
        error: (error: unknown) => {
          this.notificationError = this.errorMessage(error);
          this.notificationActionId = null;
          this.changeDetector.markForCheck();
        },
      });
    }

    const orderId = notification.data?.['orderId'];
    if (notification.eventType === 'NEW_ORDER' && typeof orderId === 'number') {
      this.navigate('orders');
      this.selectedOrder = null;
      this.orderDetail = null;
      this.modalError = '';
      this.modal = 'order';
      this.api.order(orderId).subscribe({
        next: (detail) => {
          this.orderDetail = detail;
          this.changeDetector.markForCheck();
        },
        error: (error: unknown) => {
          this.modalError = this.errorMessage(error);
          this.changeDetector.markForCheck();
        },
      });
    }
  }

  markAllNotificationsRead(): void {
    if (this.markingAllNotifications || this.unreadNotificationCount === 0) return;
    this.markingAllNotifications = true;
    this.notificationError = '';
    this.api.markAllNotificationsRead().subscribe({
      next: () => {
        this.notifications = this.notifications.map((notification) => ({
          ...notification,
          read: true,
          readAt: notification.readAt ?? new Date().toISOString(),
        }));
        this.unreadNotificationCount = 0;
        this.markingAllNotifications = false;
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => {
        this.notificationError = this.errorMessage(error);
        this.markingAllNotifications = false;
        this.changeDetector.markForCheck();
      },
    });
  }

  publishAnnouncement(): void {
    const title = this.announcementForm.title.trim();
    const body = this.announcementForm.body.trim();
    if (!title || !body) {
      this.announcementError = 'Enter a title and message before publishing.';
      return;
    }
    if (title.length > 120 || body.length > 2000) {
      this.announcementError = 'Title must be 120 characters or fewer and message 2000 or fewer.';
      return;
    }

    this.announcementBusy = true;
    this.announcementError = '';
    this.api.publishAnnouncement(title, body).subscribe({
      next: (result) => {
        this.announcementForm = { title: '', body: '' };
        this.notice = `${result.message} to ${result.recipientCount} retailers.`;
        this.error = '';
        this.announcementBusy = false;
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => {
        this.announcementError = this.errorMessage(error);
        this.announcementBusy = false;
        this.changeDetector.markForCheck();
      },
    });
  }

  loadOrders(): void {
    this.load(() => this.api.orders().subscribe({
      next: (data) => {
        this.orders = [...data].sort((left, right) =>
          (right.placedAt ? new Date(right.placedAt).getTime() : 0) -
          (left.placedAt ? new Date(left.placedAt).getTime() : 0),
        );
        this.finishLoading();
      },
      error: (error: unknown) => this.fail(error),
    }));
  }

  loadProducts(): void {
    this.load(() => forkJoin({
      products: this.api.products(),
      categories: this.api.categories(),
    }).subscribe({
      next: (result) => {
        this.products = result.products;
        this.categories = result.categories;
        this.finishLoading();
      },
      error: (error: unknown) => this.fail(error),
    }));
  }

  loadAdminCategories(): void {
    this.loading = true;
    this.error = '';
    this.api.adminCategories().subscribe({
      next: (data) => {
        this.adminCategories = data;
        this.finishLoading();
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  loadRetailers(): void {
    this.load(() => this.api.retailers().subscribe({
      next: (data) => { this.retailers = data; this.finishLoading(); },
      error: (error: unknown) => this.fail(error),
    }));
  }

  loadPayments(): void {
    this.load(() => {
      if (this.paymentMode === 'dues') {
        this.api.dues().subscribe({
          next: (data) => { this.dues = data; this.finishLoading(); },
          error: (error: unknown) => this.fail(error),
        });
        return;
      }
      const retailerId = this.retailerFilterId;
      forkJoin({
        retailers: this.api.retailers(),
        dues: this.api.dues(),
        orders: this.api.orders(),
        payments: retailerId === null
          ? this.api.payments(this.fromDate, this.toDate)
          : this.api.retailerPayments(retailerId, this.fromDate, this.toDate),
        selectedDue: retailerId === null ? of(null) : this.api.retailerDue(retailerId),
      }).subscribe({
        next: (result) => {
          this.retailers = result.retailers;
          this.dues = result.dues;
          this.portfolioOrders = result.orders;
          this.payments = [...result.payments].sort(
            (left, right) => new Date(right.paymentDate ?? 0).getTime() -
              new Date(left.paymentDate ?? 0).getTime(),
          );
          this.selectedRetailerDue = result.selectedDue;
          this.finishLoading();
        },
        error: (error: unknown) => this.fail(error),
      });
    });
  }

  loadPortfolio(): void {
    this.load(() => forkJoin({
      orders: this.api.orders(),
      dues: this.api.dues(),
    }).subscribe({
      next: (result) => {
        this.portfolioOrders = result.orders;
        this.dues = result.dues;
        this.finishLoading();
      },
      error: (error: unknown) => this.fail(error),
    }));
  }

  setPaymentMode(mode: 'history' | 'dues'): void {
    this.paymentMode = mode;
    this.loadPayments();
  }

  openOrder(order: AdminOrder): void {
    this.selectedOrder = order;
    this.orderDetail = null;
    this.orderRemarks = '';
    this.orderPaymentAmount = null;
    this.modalError = '';
    this.modal = 'order';
    this.api.order(order.id).subscribe({
      next: (detail) => {
        this.orderDetail = detail;
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => {
        this.modalError = this.errorMessage(error);
        this.changeDetector.markForCheck();
      },
    });
  }

  nextOrderStatus(status: string): string | null {
    return NEXT_STATUS[status] ?? null;
  }

  advanceOrder(): void {
    const order = this.selectedOrder;
    const next = order ? this.nextOrderStatus(order.orderStatus) : null;
    if (!order || !next) return;
    this.mutate(() => this.api.updateOrderStatus(order.id, next, this.orderRemarks), () => {
      this.success(`Order moved to ${next.replaceAll('_', ' ')}.`);
      this.modal = null;
      this.loadOrders();
    });
  }

  recordOrderPayment(): void {
    const order = this.selectedOrder;
    const amount = Number(this.orderPaymentAmount);
    const balance = Math.max(
      0,
      (this.orderDetail?.grandTotal ?? order?.grandTotal ?? 0) -
        (this.orderDetail?.paidAmount ?? 0),
    );
    if (!order) return;
    if (!Number.isFinite(amount) || amount <= 0) {
      this.modalError = 'Enter a payment amount greater than zero.';
      return;
    }
    if (amount > balance) {
      this.modalError = `Payment cannot exceed the remaining balance of ${this.money(balance)}.`;
      return;
    }
    this.modalError = '';
    this.mutate(() => this.api.recordOrderPayment(order.id, amount), () => {
      this.success('Payment collected against the order.');
      this.orderPaymentAmount = null;
      this.openOrder(order);
      this.loadOrders();
    });
  }

  openNewProduct(): void {
    this.editingProductId = null;
    this.selectedImage = null;
    this.modalError = '';
    this.productForm = this.emptyProductForm();
    this.modal = 'product';
    this.loadCategories();
  }

  editProduct(product: Product): void {
    this.editingProductId = product.id;
    this.selectedImage = null;
    this.modalError = '';
    this.productForm = {
      productName: product.productName,
      brandName: product.brandName ?? '',
      description: product.description ?? '',
      sellingPrice: product.sellingPrice,
      categoryId: product.categoryId ?? null,
      unitId: product.unitId ?? null,
    };
    this.modal = 'product';
    this.loadCategories();
  }

  loadCategories(): void {
    this.api.categories().subscribe({
      next: (categories) => {
        this.categories = categories;
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => {
        if (this.modal) this.modalError = this.errorMessage(error);
        else this.error = this.errorMessage(error);
        this.changeDetector.markForCheck();
      },
    });
  }

  chooseImage(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedImage = input.files?.[0] ?? null;
  }

  saveProduct(): void {
    const form = this.productForm;
    if (!form.productName.trim() || !form.categoryId || !form.unitId ||
        form.sellingPrice === null || !Number.isFinite(Number(form.sellingPrice)) ||
        Number(form.sellingPrice) < 0) {
      this.modalError = 'Complete all required product fields with a valid price.';
      return;
    }
    this.modalError = '';
    const payload: Record<string, unknown> = {
      categoryId: Number(form.categoryId),
      unitId: Number(form.unitId),
      productName: form.productName.trim(),
      sellingPrice: Number(form.sellingPrice),
    };
    if (this.editingProductId) {
      payload['description'] = form.description.trim();
      payload['brandName'] = form.brandName.trim();
    } else {
      if (form.description.trim()) payload['description'] = form.description.trim();
      if (form.brandName.trim()) payload['brandName'] = form.brandName.trim();
    }
    this.mutate(
      () => this.api.saveProduct(payload, this.selectedImage, this.editingProductId ?? undefined),
      () => {
        this.success(this.editingProductId ? 'Product updated.' : 'Product created.');
        this.modal = null;
        this.loadProducts();
      },
    );
  }

  deleteProduct(product: Product): void {
    if (!window.confirm(`Delete "${product.productName}"? This action cannot be undone.`)) return;
    this.mutate(() => this.api.deleteProduct(product.id), () => {
      this.success('Product deleted.');
      this.loadProducts();
    });
  }

  openNewCategory(): void {
    this.editingCategoryId = null;
    this.categoryForm = { name: '', parentId: 0, description: '' };
    this.modalError = '';
    this.modal = 'category';
  }

  editCategory(category: AdminCategory): void {
    this.editingCategoryId = category.id;
    this.categoryForm = {
      name: category.name,
      parentId: category.parentId || 0,
      description: category.description ?? '',
    };
    this.modalError = '';
    this.modal = 'category';
  }

  saveCategory(): void {
    const form = this.categoryForm;
    const name = form.name.trim();
    if (!name || name.length > 120) {
      this.modalError = 'Enter a category name of 1 to 120 characters.';
      return;
    }
    if (form.parentId !== 0 && !this.categoryParentOptions.some((category) => category.id === form.parentId)) {
      this.modalError = 'Choose a valid parent category.';
      return;
    }
    const payload = {
      name,
      parentId: Number(form.parentId) || 0,
      description: form.description.trim(),
    };
    const categoryId = this.editingCategoryId;
    const request: () => Observable<unknown> = () => categoryId === null
      ? this.api.createCategory(payload)
      : this.api.updateCategory(categoryId, payload);
    this.mutate(request, () => {
      this.success(categoryId === null ? 'Category created.' : 'Category updated.');
      this.modal = null;
      this.loadAdminCategories();
    });
  }

  deleteCategory(category: AdminCategory): void {
    if (!window.confirm(`Delete "${category.name}"? Categories with products or subcategories cannot be deleted.`)) return;
    this.mutate(() => this.api.deleteCategory(category.id), () => {
      this.success('Category deleted.');
      this.loadAdminCategories();
    });
  }

  openNewRetailer(): void {
    this.editingRetailerId = null;
    this.modalError = '';
    this.retailerForm = {
      businessName: '',
      mobileNumber: '',
      contactName: '',
      villageCity: '',
      district: '',
      addressLine1: '',
      password: '',
    };
    this.modal = 'retailer';
  }

  editRetailer(retailer: Retailer): void {
    this.editingRetailerId = retailer.id;
    this.modalError = '';
    this.retailerForm = {
      businessName: retailer.businessName,
      mobileNumber: retailer.mobileNumber,
      contactName: retailer.contactName,
      villageCity: retailer.villageCity,
      district: retailer.district,
      addressLine1: retailer.addressLine1 ?? '',
      password: '',
    };
    this.modal = 'retailer';
  }

  saveRetailer(): void {
    const form = this.retailerForm;
    if (!form.businessName.trim() || !form.contactName.trim() ||
        !form.villageCity.trim() || !form.district.trim() ||
        !form.addressLine1.trim() ||
        !/^[6-9][0-9]{9}$/.test(form.mobileNumber.trim()) ||
        (this.editingRetailerId === null && form.password.length < 8)) {
      this.modalError = this.editingRetailerId === null && form.password.length < 8
        ? 'Password must be at least 8 characters.'
        : 'Enter all required retailer details and a valid mobile number.';
      return;
    }
    this.modalError = '';
    const { password, ...details } = form;
    const request = this.editingRetailerId === null
      ? this.api.addRetailer({ ...details, password })
      : this.api.updateRetailer(this.editingRetailerId, details);
    this.mutate(() => request, () => {
      this.success(this.editingRetailerId === null ? 'Retailer added.' : 'Retailer updated.');
      this.modal = null;
      this.loadRetailers();
    });
  }

  deactivateRetailer(retailer: Retailer): void {
    if (!window.confirm(`Disable access for "${retailer.businessName}"? This will deactivate the account.`)) return;
    this.mutate(() => this.api.deleteRetailer(retailer.id), () => {
      this.success('Retailer account deactivated.');
      this.loadRetailers();
    });
  }

  reactivateRetailer(retailer: Retailer): void {
    this.mutate(() => this.api.reactivateRetailer(retailer.id), () => {
      this.success('Retailer account reactivated.');
      this.loadRetailers();
    });
  }

  openCollection(due: RetailerDue): void {
    this.modalError = '';
    this.selectedDue = due;
    this.collectionForm = {
      amount: due.outstandingDue,
      paymentMethod: 'CASH',
      paymentDate: this.today(),
      referenceNumber: '',
      notes: '',
    };
    this.modal = 'collect';
  }

  saveCollection(): void {
    const due = this.selectedDue;
    const form = this.collectionForm;
    const amount = Number(form.amount);
    if (!due || !Number.isFinite(amount) || amount <= 0 ||
        amount > due.outstandingDue || !form.paymentDate) {
      this.modalError = 'Enter a valid amount within the outstanding balance and select a payment date.';
      return;
    }
    this.modalError = '';
    this.mutate(
      () => this.api.collectPayment(due.retailerId, {
        amount,
        paymentMethod: form.paymentMethod,
        paymentDate: form.paymentDate,
        referenceNumber: form.referenceNumber.trim(),
        notes: form.notes.trim(),
      }),
      () => {
        this.success('Payment collected.');
        this.modal = null;
        this.loadPayments();
      },
    );
  }

  imageSource(image?: string): string {
    if (!image) return '';
    if (image.startsWith('data:') || image.startsWith('http')) return image;
    return `data:image/jpeg;base64,${image}`;
  }

  initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }

  categoryParentName(parentId: number): string {
    return this.adminCategories.find((category) => category.id === parentId)?.name ?? '—';
  }

  money(value: number | null | undefined): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(Number(value) || 0);
  }

  date(value?: string | null): string {
    if (!value) return '—';
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? '—'
      : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
  }

  closeModal(): void {
    if (!this.busy) {
      this.modal = null;
      this.modalError = '';
    }
  }

  logout(): void {
    this.auth.logout().subscribe({
      next: () => void this.router.navigate(['/login']),
      error: () => void this.router.navigate(['/login']),
    });
  }

  private load(start: () => void): void {
    this.loading = true;
    this.error = '';
    this.notice = '';
    start();
  }

  private fail(error: unknown): void {
    this.error = this.errorMessage(error);
    this.finishLoading();
  }

  private finishLoading(): void {
    this.loading = false;
    this.changeDetector.markForCheck();
  }

  private mutate<T>(request: () => import('rxjs').Observable<T>, success: () => void): void {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.modalError = '';
    request().subscribe({
      next: () => {
        this.busy = false;
        success();
        this.changeDetector.markForCheck();
      },
      error: (error: unknown) => {
        this.busy = false;
        const message = this.errorMessage(error);
        if (this.modal) this.modalError = message;
        else this.error = message;
        this.changeDetector.markForCheck();
      },
    });
  }

  private success(message: string): void {
    this.notice = message;
    this.error = '';
  }

  private errorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const responseMessage = typeof error.error === 'string'
        ? error.error
        : error.error?.message ?? error.error?.detail ?? error.error?.error;
      if (typeof responseMessage === 'string' && responseMessage.trim()) {
        return responseMessage.trim();
      }
      if (error.status === 0) return 'Unable to reach the API. Check the connection and server CORS configuration.';
      if (error.status === 401) return 'Session expired. Please sign in again.';
      if (error.status === 403) return 'You are not authorized to perform this action.';
      return `Request failed (${error.status}). Please try again.`;
    }
    return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
  }

  private emptyProductForm(): {
    productName: string;
    brandName: string;
    description: string;
    sellingPrice: number | null;
    categoryId: number | null;
    unitId: number | null;
  } {
    return { productName: '', brandName: '', description: '', sellingPrice: null, categoryId: null, unitId: null };
  }

  private emptyCollectionForm(): {
    amount: number;
    paymentMethod: string;
    paymentDate: string;
    referenceNumber: string;
    notes: string;
  } {
    return { amount: 0, paymentMethod: 'CASH', paymentDate: this.today(), referenceNumber: '', notes: '' };
  }

  private today(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  private productCategoryName(product: Product): string {
    return product.categoryName?.trim() ||
      this.categories.find((category) => category.id === product.categoryId)?.name ||
      'Uncategorized';
  }

  barHeight(value: number, points: ChartPoint[]): number {
    const maximum = Math.max(0, ...points.map((point) => point.value));
    return maximum === 0 ? 3 : Math.max(3, (value / maximum) * 100);
  }

  private dailyPortfolioPoints(count: boolean): ChartPoint[] {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - 13);
    return Array.from({ length: 14 }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      const value = this.portfolioOrders.reduce((total, order) => {
        if (!order.placedAt) return total;
        const placed = new Date(order.placedAt);
        const sameDay = placed.getFullYear() === day.getFullYear() &&
          placed.getMonth() === day.getMonth() &&
          placed.getDate() === day.getDate();
        return sameDay ? total + (count ? 1 : order.grandTotal) : total;
      }, 0);
      return { label: new Intl.DateTimeFormat('en', { day: '2-digit', month: 'short' }).format(day), value };
    });
  }
}

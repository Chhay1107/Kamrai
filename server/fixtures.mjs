export const snapshot = () => ({
  shop: { name: 'Test shop', currency: 'USD', exchangeRate: 4000 },
  telegram: { dailyReportEnabled: true, deliveryTime: '20:00', reportLanguage: 'en', dailyPdfEnabled: false },
  sales: [{ id: 'sale-1', status: 'completed', paymentMethod: 'cash',
    createdAt: '2026-12-10T03:00:00Z', subtotal: 20, discount: 2, total: 18,
    items: [{ unitPrice: 10, unitCost: 4, quantity: 2 }] }],
  expenses: [{ amount: 3, date: '2026-12-10' }],
});


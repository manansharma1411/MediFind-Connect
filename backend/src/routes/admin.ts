import { Router } from 'express';
import {
  adminVerificationController,
  createAdminVerificationController,
} from '../controllers/adminVerificationController.js';
import {
  adminUserController,
  createAdminUserController,
} from '../controllers/adminUserController.js';
import {
  adminMedicineController,
  createAdminMedicineController,
} from '../controllers/adminMedicineController.js';
import {
  adminAnalyticsController,
  createAdminAnalyticsController,
} from '../controllers/adminAnalyticsController.js';
import {
  adminAuditController,
  createAdminAuditController,
} from '../controllers/adminAuditController.js';
import {
  adminSettingsController,
  createAdminSettingsController,
} from '../controllers/adminSettingsController.js';
import {
  AdminRoleChecker,
  createRequireAdmin,
  requireAdmin,
  TokenVerifier,
} from '../middleware/auth.js';
import { AdminVerificationService } from '../services/adminVerificationService.js';
import { AdminUserService } from '../services/adminUserService.js';
import { AdminMedicineService } from '../services/adminMedicineService.js';
import { AdminAnalyticsService } from '../services/adminAnalyticsService.js';
import { AdminAuditService } from '../services/adminAuditService.js';
import { AdminSettingsService } from '../services/adminSettingsService.js';

export function createAdminRouter(options?: {
  verificationService?: AdminVerificationService;
  userService?: AdminUserService;
  medicineService?: AdminMedicineService;
  analyticsService?: AdminAnalyticsService;
  auditService?: AdminAuditService;
  settingsService?: AdminSettingsService;
  tokenVerifier?: TokenVerifier;
  adminRoleChecker?: AdminRoleChecker;
}): Router {
  const router = Router();
  const controller = options?.verificationService
    ? createAdminVerificationController(options.verificationService)
    : adminVerificationController;
  const userCtrl = options?.userService
    ? createAdminUserController(options.userService)
    : adminUserController;
  const medicineCtrl = options?.medicineService
    ? createAdminMedicineController(options.medicineService)
    : adminMedicineController;
  const analyticsCtrl = options?.analyticsService
    ? createAdminAnalyticsController(options.analyticsService)
    : adminAnalyticsController;
  const auditCtrl = options?.auditService
    ? createAdminAuditController(options.auditService)
    : adminAuditController;
  const settingsCtrl = options?.settingsService
    ? createAdminSettingsController(options.settingsService)
    : adminSettingsController;
  const adminGuard =
    options?.tokenVerifier || options?.adminRoleChecker
      ? createRequireAdmin(options.tokenVerifier, options.adminRoleChecker)
      : requireAdmin;

  // All admin routes strictly require verified JWT + administrator role
  router.use(adminGuard);

  router.get('/me', controller.getAdminProfile);
  router.get('/pharmacies', controller.listAllPharmacies);
  router.get('/pharmacies/pending', controller.listPendingPharmacies);
  router.get('/pharmacies/:id', controller.getVerificationDetails);
  router.patch('/pharmacies/:id/status', controller.updatePharmacyStatus);
  router.get('/pharmacies/:id/verification', controller.getVerificationDetails);
  router.patch('/pharmacies/:id/verification', controller.verifyPharmacy);

  // User & Role Management (strictly admin-only)
  router.get('/users', userCtrl.listUsers);
  router.get('/users/:id', userCtrl.getUserDetails);
  router.patch('/users/:id/status', userCtrl.updateUserStatus);
  router.patch('/users/:id/role', userCtrl.updateUserRole);

  // Master Medicine Catalog Management (strictly admin-only)
  router.get('/medicines', medicineCtrl.listMedicines);
  router.get('/medicines/:id', medicineCtrl.getMedicineDetails);
  router.post('/medicines', medicineCtrl.createMedicine);
  router.patch('/medicines/:id', medicineCtrl.updateMedicine);
  router.patch('/medicines/:id/status', medicineCtrl.updateMedicineStatus);

  // Platform Analytics (strictly admin-only, k-anonymous & aggregated)
  router.get('/analytics', analyticsCtrl.getPlatformAnalytics);

  // Immutable Audit Logs (strictly admin-only, read-only)
  router.get('/audit-logs', auditCtrl.listAuditLogs);

  // Platform Settings (strictly admin-only, whitelisted & audited)
  router.get('/settings', settingsCtrl.getSettings);
  router.patch('/settings', settingsCtrl.updateSettings);

  return router;
}

export default createAdminRouter();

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
  AdminRoleChecker,
  createRequireAdmin,
  requireAdmin,
  TokenVerifier,
} from '../middleware/auth.js';
import { AdminVerificationService } from '../services/adminVerificationService.js';
import { AdminUserService } from '../services/adminUserService.js';

export function createAdminRouter(options?: {
  verificationService?: AdminVerificationService;
  userService?: AdminUserService;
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

  return router;
}

export default createAdminRouter();

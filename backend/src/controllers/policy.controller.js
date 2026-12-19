// src/controllers/policy.controller.js
import { policyService } from '../services/policy.service.js';
import { ResponseUtil } from '../utils/response.js';

export class PolicyController {
  getPolicies = async (req, res, next) => {
    try {
      const policies = await policyService.getEffectivePolicies(true);
      return ResponseUtil.sendSuccess(res, { policies });
    } catch (error) {
      next(error);
    }
  };

  updatePolicies = async (req, res, next) => {
    try {
      const policies = await policyService.updatePolicies(req.body || {}, req.user.userId, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
      return ResponseUtil.sendSuccess(res, { policies }, 'Security policies updated and enforced');
    } catch (error) {
      next(error);
    }
  };
}

export const policyController = new PolicyController();

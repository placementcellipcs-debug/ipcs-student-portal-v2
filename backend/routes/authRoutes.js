const express = require('express');
const router = express.Router();
const { registerUser, loginUser, requestPasswordReset, resetPassword, getCourses, getBranches } = require('../controllers/authController');
const {
  forgotPasswordRateLimit,
  loginRateLimit,
  registerRateLimit,
  resetPasswordRateLimit,
} = require('../middleware/authRateLimit');

router.post('/register', registerRateLimit, registerUser);
router.post('/login', loginRateLimit, loginUser);
router.post('/forgot-password', forgotPasswordRateLimit, requestPasswordReset);
router.post('/reset-password', resetPasswordRateLimit, resetPassword);
router.get('/courses', getCourses);
router.get('/branches', getBranches);

module.exports = router;

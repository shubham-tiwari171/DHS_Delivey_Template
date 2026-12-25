import mongoose from 'mongoose';

const loginLogSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  email: { type: String, required: true, lowercase: true, index: true },
  username: { type: String, default: '' },
  authProvider: { type: String, enum: ['google', 'local'], required: true },
  roleAtLogin: { type: String, default: 'UNASSIGNED' },
  loginStatus: {
    type: String,
    enum: ['SUCCESS', 'PENDING', 'DISABLED', 'FAILED'],
    required: true,
  },
  ipAddress: { type: String, default: '' },
  loginCount: { type: Number, default: 1 },
  loginAt: { type: Date, default: Date.now },
});

export default mongoose.model('LoginLog', loginLogSchema);

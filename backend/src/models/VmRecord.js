import mongoose from 'mongoose';

const vmRecordSchema = new mongoose.Schema(
  {
    clientName: { type: String, trim: true, default: '' },
    vmName: { type: String, trim: true, default: '' },
    ipAddress: { type: String, trim: true, default: '' },
    dhsRepresentative: { type: String, trim: true, default: '' },
    osType: { type: String, trim: true, default: '' },
    vcpu: { type: String, trim: true, default: '' },
    ram: { type: String, trim: true, default: '' },
    storage: { type: String, trim: true, default: '' },
    status: { type: String, trim: true, default: 'Delivered' },
    createdBy: { type: String, trim: true, default: '' },
  },
  { timestamps: true, strict: false }
);

// Indexes for fast sorting & lookup across 100,000+ VM records
vmRecordSchema.index({ updatedAt: -1 });
vmRecordSchema.index({ recordId: 1 });
vmRecordSchema.index({ status: 1, updatedAt: -1 });

export const VmRecord = mongoose.model('VmRecord', vmRecordSchema);
export default VmRecord;

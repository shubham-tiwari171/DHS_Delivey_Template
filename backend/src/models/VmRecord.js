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

export const VmRecord = mongoose.model('VmRecord', vmRecordSchema);
export default VmRecord;

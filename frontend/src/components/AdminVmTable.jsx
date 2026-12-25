import React from 'react';

export default function AdminVmTable({ records = [], onView, onEdit, onDelete }) {
  return (
    <div className="border rounded-xl overflow-x-auto bg-white">
      <table className="w-full text-left text-xs">
        <thead className="bg-black text-white">
          <tr>
            <th className="p-3">Client / VM Name</th>
            <th className="p-3">IP Address</th>
            <th className="p-3">DHS Representative</th>
            <th className="p-3">Specs</th>
            <th className="p-3">Status</th>
            <th className="p-3">Actions</th>
          </tr>
        </thead>
        <tbody>
          {records.length === 0 ? (
            <tr>
              <td colSpan="6" className="p-4 text-center text-gray-500">
                No VM delivery records found.
              </td>
            </tr>
          ) : (
            records.map((vm) => (
              <tr key={vm._id} className="border-t hover:bg-gray-50">
                <td className="p-3">
                  <div className="font-semibold">{vm.clientName || '-'}</div>
                  <div className="text-gray-500">{vm.vmName || '-'}</div>
                </td>
                <td className="p-3 font-mono">{vm.ipAddress || '-'}</td>
                <td className="p-3 font-medium text-orange-700">
                  {vm.dhsRepresentative || vm.representative || '-'}
                </td>
                <td className="p-3">
                  {[vm.vcpu, vm.ram, vm.storage].filter(Boolean).join(' / ') || '-'}
                </td>
                <td className="p-3">
                  <span className="px-2 py-0.5 rounded bg-green-100 text-green-700 font-semibold">
                    {vm.status || 'Delivered'}
                  </span>
                </td>
                <td className="p-3 flex gap-2">
                  {onView && (
                    <button onClick={() => onView(vm)} className="px-2 py-1 rounded bg-gray-100 hover:bg-gray-200">
                      View
                    </button>
                  )}
                  {onEdit && (
                    <button onClick={() => onEdit(vm)} className="px-2 py-1 rounded bg-blue-50 text-blue-600">
                      Edit
                    </button>
                  )}
                  {onDelete && (
                    <button onClick={() => onDelete(vm._id)} className="px-2 py-1 rounded bg-red-50 text-red-600">
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

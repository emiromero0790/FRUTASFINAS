import React, { useState } from 'react';
import { Card } from '../../components/Common/Card';
import { DataTable } from '../../components/Common/DataTable';
import { useEmpleados } from '../../hooks/useEmpleados';
import { useUsers } from '../../hooks/useUsers';
import { Plus, Edit, Trash2, X } from 'lucide-react';
import { Empleado, PuestoEmpleado } from '../../types';

interface EmpleadoFormProps {
  empleado?: Empleado | null;
  onSave: (empleadoData: Omit<Empleado, 'id' | 'created_at' | 'updated_at'>) => void;
  onCancel: () => void;
}

const PUESTOS: PuestoEmpleado[] = [
  'AUXILIAR ADMINISTRATIVO',
  'AUXILIAR PRODUCCION',
  'DIRECTOR',
  'GERENTE',
  'JEFE DE DEPARTAMENTO',
  'OPERADOR',
  'SUPERVISOR'
];

function EmpleadoForm({ empleado, onSave, onCancel }: EmpleadoFormProps) {
  const { users } = useUsers();
  const [formData, setFormData] = useState({
    nombre: empleado?.nombre || '',
    apellido_paterno: empleado?.apellido_paterno || '',
    apellido_materno: empleado?.apellido_materno || '',
    rfc: empleado?.rfc || '',
    curp: empleado?.curp || '',
    empresa: empleado?.empresa || '',
    puesto: empleado?.puesto || '' as PuestoEmpleado | '',
    telefono: empleado?.telefono || '',
    usuario_asociado: empleado?.usuario_asociado || ''
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [usuarioSearchTerm, setUsuarioSearchTerm] = useState('');

  const validateForm = () => {
    const newErrors: Record<string, string> = {};
    
    if (!formData.nombre.trim()) newErrors.nombre = 'El nombre es requerido';
    if (!formData.apellido_paterno.trim()) newErrors.apellido_paterno = 'El apellido paterno es requerido';
    if (formData.rfc && formData.rfc.length !== 13 && formData.rfc.length !== 0) {
      newErrors.rfc = 'El RFC debe tener 13 caracteres';
    }
    if (formData.curp && formData.curp.length !== 18 && formData.curp.length !== 0) {
      newErrors.curp = 'El CURP debe tener 18 caracteres';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!validateForm()) {
      return;
    }
    
    onSave({
      nombre: formData.nombre,
      apellido_paterno: formData.apellido_paterno,
      apellido_materno: formData.apellido_materno || undefined,
      rfc: formData.rfc || undefined,
      curp: formData.curp || undefined,
      empresa: formData.empresa || undefined,
      puesto: formData.puesto || undefined,
      telefono: formData.telefono || undefined,
      usuario_asociado: formData.usuario_asociado || undefined
    });
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-gray-200 bg-blue-600 rounded-t-lg">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">
              {empleado ? 'Editar Empleado' : 'Nuevo Empleado'}
            </h2>
            <button
              onClick={onCancel}
              className="text-white hover:text-gray-200"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Nombre *
              </label>
              <input
                type="text"
                value={formData.nombre}
                onChange={(e) => setFormData({ ...formData, nombre: e.target.value })}
                className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.nombre ? 'border-red-300 bg-red-50' : 'border-gray-300'
                }`}
                placeholder="Nombre(s)"
              />
              {errors.nombre && <p className="text-red-500 text-xs mt-1">{errors.nombre}</p>}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Apellido Paterno *
              </label>
              <input
                type="text"
                value={formData.apellido_paterno}
                onChange={(e) => setFormData({ ...formData, apellido_paterno: e.target.value })}
                className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.apellido_paterno ? 'border-red-300 bg-red-50' : 'border-gray-300'
                }`}
                placeholder="Apellido paterno"
              />
              {errors.apellido_paterno && <p className="text-red-500 text-xs mt-1">{errors.apellido_paterno}</p>}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Apellido Materno
              </label>
              <input
                type="text"
                value={formData.apellido_materno}
                onChange={(e) => setFormData({ ...formData, apellido_materno: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Apellido materno"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                RFC
              </label>
              <input
                type="text"
                value={formData.rfc}
                onChange={(e) => setFormData({ ...formData, rfc: e.target.value.toUpperCase() })}
                maxLength={13}
                className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.rfc ? 'border-red-300 bg-red-50' : 'border-gray-300'
                }`}
                placeholder="RFC (13 caracteres)"
              />
              {errors.rfc && <p className="text-red-500 text-xs mt-1">{errors.rfc}</p>}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                CURP
              </label>
              <input
                type="text"
                value={formData.curp}
                onChange={(e) => setFormData({ ...formData, curp: e.target.value.toUpperCase() })}
                maxLength={18}
                className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.curp ? 'border-red-300 bg-red-50' : 'border-gray-300'
                }`}
                placeholder="CURP (18 caracteres)"
              />
              {errors.curp && <p className="text-red-500 text-xs mt-1">{errors.curp}</p>}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Empresa
              </label>
              <input
                type="text"
                value={formData.empresa}
                onChange={(e) => setFormData({ ...formData, empresa: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Empresa"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Puesto
              </label>
              <select
                value={formData.puesto}
                onChange={(e) => setFormData({ ...formData, puesto: e.target.value as PuestoEmpleado | '' })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Seleccionar puesto...</option>
                {PUESTOS.map((puesto) => (
                  <option key={puesto} value={puesto}>
                    {puesto}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Teléfono
              </label>
              <input
                type="tel"
                value={formData.telefono}
                onChange={(e) => setFormData({ ...formData, telefono: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Teléfono"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Usuario Asociado
              </label>
              <input
                type="text"
                list="usuarios-list"
                value={formData.usuario_asociado}
                onChange={(e) => {
                  setFormData({ ...formData, usuario_asociado: e.target.value });
                  setUsuarioSearchTerm(e.target.value);
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Seleccionar o escribir usuario ID (opcional)"
              />
              <datalist id="usuarios-list">
                {users
                  .filter(user => 
                    !usuarioSearchTerm || 
                    user.id.toLowerCase().includes(usuarioSearchTerm.toLowerCase()) ||
                    user.email.toLowerCase().includes(usuarioSearchTerm.toLowerCase()) ||
                    (user.full_name && user.full_name.toLowerCase().includes(usuarioSearchTerm.toLowerCase()))
                  )
                  .map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.full_name || user.email} ({user.id})
                    </option>
                  ))}
              </datalist>
            </div>
          </div>

          <div className="mt-6 flex justify-end space-x-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              {empleado ? 'Actualizar' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function Empleados() {
  const { empleados, loading, error, createEmpleado, updateEmpleado, deleteEmpleado } = useEmpleados();
  const [showForm, setShowForm] = useState(false);
  const [editingEmpleado, setEditingEmpleado] = useState<Empleado | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const handleEdit = (empleado: Empleado) => {
    setEditingEmpleado(empleado);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    if (confirm('¿Está seguro de eliminar este empleado?')) {
      try {
        await deleteEmpleado(id);
      } catch (err) {
        alert('Error al eliminar el empleado: ' + (err instanceof Error ? err.message : 'Error desconocido'));
      }
    }
  };

  const handleSave = async (empleadoData: Omit<Empleado, 'id' | 'created_at' | 'updated_at'>) => {
    try {
      if (editingEmpleado) {
        await updateEmpleado(editingEmpleado.id, empleadoData);
        alert('Empleado actualizado exitosamente');
      } else {
        await createEmpleado(empleadoData);
        alert('Empleado creado exitosamente');
      }
      setShowForm(false);
      setEditingEmpleado(null);
    } catch (err) {
      alert('Error al guardar el empleado: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    }
  };

  const filteredEmpleados = empleados.filter(emp => {
    const fullName = `${emp.nombre} ${emp.apellido_paterno} ${emp.apellido_materno || ''}`.toLowerCase();
    return fullName.includes(searchTerm.toLowerCase()) ||
           emp.rfc?.toLowerCase().includes(searchTerm.toLowerCase()) ||
           emp.curp?.toLowerCase().includes(searchTerm.toLowerCase());
  });

  const columns = [
    { key: 'nombre', label: 'Nombre', sortable: true },
    { key: 'apellido_paterno', label: 'Apellido Paterno', sortable: true },
    { key: 'apellido_materno', label: 'Apellido Materno', sortable: true },
    { key: 'rfc', label: 'RFC', sortable: true },
    { key: 'empresa', label: 'Empresa', sortable: true },
    { key: 'puesto', label: 'Puesto', sortable: true },
    { key: 'telefono', label: 'Teléfono', sortable: false },
    {
      key: 'acciones',
      label: 'Acciones',
      render: (_: any, empleado: Empleado) => (
        <div className="flex items-center space-x-2">
          <button
            onClick={() => handleEdit(empleado)}
            className="p-1 text-blue-600 hover:text-blue-800"
            title="Editar"
          >
            <Edit size={16} />
          </button>
          <button
            onClick={() => handleDelete(empleado.id)}
            className="p-1 text-red-600 hover:text-red-800"
            title="Eliminar"
          >
            <Trash2 size={16} />
          </button>
        </div>
      )
    }
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <p className="text-red-600 mb-4">Error: {error}</p>
          <button 
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Empleados</h1>
        <button
          onClick={() => {
            setEditingEmpleado(null);
            setShowForm(true);
          }}
          className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus size={16} />
          <span>Nuevo Empleado</span>
        </button>
      </div>

      <Card title="Listado de Empleados">
        <div className="mb-4">
          <input
            type="text"
            placeholder="Buscar por nombre, RFC o CURP..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        
        <DataTable
          data={filteredEmpleados}
          columns={columns}
          title="Empleados"
          searchable={false}
          exportable={true}
        />
      </Card>

      {showForm && (
        <EmpleadoForm
          empleado={editingEmpleado}
          onSave={handleSave}
          onCancel={() => {
            setShowForm(false);
            setEditingEmpleado(null);
          }}
        />
      )}
    </div>
  );
}

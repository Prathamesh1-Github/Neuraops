import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { format } from 'date-fns';
import { 
  AlertCircle, 
  CheckCircle2, 
  Clock, 
  Package, 
  Truck, 
  User, 
  Phone, 
  Mail,
  Building,
  DollarSign
} from 'lucide-react';
import { getOrder } from '../../api/index';
import { Order } from '../../types/index';

function OrderDetail() {
  const { orderId } = useParams<{ orderId: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchOrder = async () => {
      try {
        if (!orderId) return;
        const data = await getOrder(orderId);
        setOrder(data.order);
      } catch (err) {
        setError('Failed to fetch order details');
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [orderId]);

  if (loading) return <div className="flex items-center justify-center h-screen">Loading...</div>;
  if (error) return <div className="text-red-500 text-center p-4">{error}</div>;
  if (!order) return <div className="text-center p-4">Order not found</div>;

  const isDelayed = new Date(order.deliveryDate) < new Date();
  const progressPercentage = (order.quantityDelivered / order.quantityOrdered) * 100;
  const totalValue = order.sellingPrice * order.quantityOrdered;
  const remainingValue = order.sellingPrice * order.remainingQuantity;

  return (
    <div className="p-6 w-screen mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Order #{order._id.slice(-6)}</h1>
        <p className="text-gray-500">Created on {format(new Date(order.orderDate), 'dd MMM yyyy')}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        {/* Customer Information */}
        <div className="  p-6 rounded-lg shadow-sm border">
          <h2 className="text-xl font-semibold mb-4">Customer Information</h2>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <User className="w-5 h-5 text-gray-400" />
              <div>
                <p className="text-sm text-gray-500">Customer Name</p>
                <p className="font-medium">{order.customerId.customerName}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Phone className="w-5 h-5 text-gray-400" />
              <div>
                <p className="text-sm text-gray-500">Contact Number</p>
                <p className="font-medium">{order.customerId.phoneNumber}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Mail className="w-5 h-5 text-gray-400" />
              <div>
                <p className="text-sm text-gray-500">Email</p>
                <p className="font-medium">{order.customerId.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Building className="w-5 h-5 text-gray-400" />
              <div>
                <p className="text-sm text-gray-500">Company Address</p>
                <p className="font-medium">{order.customerId.companyAddress}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Order Summary */}
        <div className="  p-6 rounded-lg shadow-sm border">
          <h2 className="text-xl font-semibold mb-4">Order Summary</h2>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Package className="w-5 h-5 text-gray-400" />
              <div>
                <p className="text-sm text-gray-500">Product</p>
                <p className="font-medium">{order.productId.productName}</p>
                <p className="text-sm text-gray-500">SKU: {order.productId.productSKU}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <DollarSign className="w-5 h-5 text-gray-400" />
              <div>
                <p className="text-sm text-gray-500">Price Per Unit</p>
                <p className="font-medium">₹{order.sellingPrice.toLocaleString()}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-gray-400" />
              <div>
                <p className="text-sm text-gray-500">Delivery Date</p>
                <p className="font-medium">{format(new Date(order.deliveryDate), 'dd MMM yyyy')}</p>
                {isDelayed && (
                  <span className="text-sm text-red-500 flex items-center gap-1">
                    <AlertCircle className="w-4 h-4" /> Delayed
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Progress Tracker */}
      <div className="  p-6 rounded-lg shadow-sm border mb-8">
        <h2 className="text-xl font-semibold mb-4">Order Progress</h2>
        <div className="relative pt-1">
          <div className="flex mb-2 items-center justify-between">
            <div>
              <span className="text-xs font-semibold inline-block py-1 px-2 uppercase rounded-full text-green-600 bg-green-100">
                Progress
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs font-semibold inline-block text-green-600">
                {progressPercentage.toFixed(1)}%
              </span>
            </div>
          </div>
          <div className="overflow-hidden h-2 mb-4 text-xs flex rounded bg-green-50">
            <div 
              style={{ width: `${progressPercentage}%` }}
              className="shadow-none flex flex-col text-center whitespace-nowrap text-white justify-center bg-green-500"
            ></div>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-4">
            <div className="  -50 p-4 rounded-lg">
              <p className="text-sm text-gray-500">Delivered</p>
              <p className="text-xl font-semibold">{order.quantityDelivered} units</p>
            </div>
            <div className="  -50 p-4 rounded-lg">
              <p className="text-sm text-gray-500">Remaining</p>
              <p className="text-xl font-semibold">{order.remainingQuantity} units</p>
            </div>
          </div>
        </div>
      </div>

      {/* Financial Summary */}
      <div className="  p-6 rounded-lg shadow-sm border">
        <h2 className="text-xl font-semibold mb-4">Financial Summary</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="  -50 p-4 rounded-lg">
            <p className="text-sm text-gray-500">Total Order Value</p>
            <p className="text-xl font-semibold">₹{totalValue.toLocaleString()}</p>
          </div>
          <div className="  -50 p-4 rounded-lg">
            <p className="text-sm text-gray-500">Remaining Value</p>
            <p className="text-xl font-semibold">₹{remainingValue.toLocaleString()}</p>
          </div>
          <div className="  -50 p-4 rounded-lg">
            <p className="text-sm text-gray-500">Delivery Cost</p>
            <p className="text-xl font-semibold">₹{order.deliveryCost.toLocaleString()}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default OrderDetail;
// components/ProductionInsights.jsx
import React, { useEffect, useState } from 'react';
import axios from 'axios';

const ProductProductionInsights = () => {
    const [data, setData] = useState(null);

    useEffect(() => {
        axios.get('http://localhost:3000/api/v1/production-insights/product-insights')
            .then(res => setData(res.data))
            .catch(err => console.error(err));
    }, []);

    if (!data) return <div>Loading...</div>;

    return (
        <div className="p-4">
            <h2 className="text-xl font-bold">Overall Production Insights</h2>
            <div className="mb-4">
                <p>Total Units Produced: {data.overall.totalUnitsProduced}</p>
                <p>Good Units (No Rework): {data.overall.goodUnitsWithoutRework}</p>
                <p>Scrap Units: {data.overall.scrapUnits}</p>
                <p>Rework Ratio: {data.overall.reworkRatio}</p>
                <p>Yield: {data.overall.yieldPercentage}%</p>
            </div>

            <h2 className="text-xl font-bold mt-6">Per Product Insights</h2>
            {data.insights.map((item, i) => (
                <div key={i} className="border p-4 mb-4 rounded shadow">
                    <h3 className="text-lg font-semibold">{item.product.productName}</h3>
                    <p>Total Units: {item.totalUnitsProduced}</p>
                    <p>Good Units: {item.goodUnitsWithoutRework}</p>
                    <p>Scrap Units: {item.scrapUnits}</p>
                    <p>Rework Ratio: {item.reworkRatio}</p>
                    <p>Yield: {item.yieldPercentage}%</p>
                    <p>Production Cost: ₹{item.productionCost}</p>
                </div>
            ))}
        </div>
    );
};

export default ProductProductionInsights;

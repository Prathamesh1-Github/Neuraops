


import { Products } from './products';
import { Productions } from './productions';
import { ProductProductions } from './product-productions';
import { Dashboard } from './dashboard';


function MainProduction() {
    return (
        <div>
            <Dashboard />
            <Products />
            <Productions />
            <ProductProductions />
        </div>
    );
}

export default MainProduction;